<?php
/**
 * WDS Editor file manager endpoints for PHP 7.4+ (single file, no framework).
 * Implements the JSON contract v1:
 *
 *   fileManager: {
 *     listUrl:   '/files.php?action=list',
 *     uploadUrl: '/files.php?action=upload',
 *     deleteUrl: '/files.php?action=delete',
 *     folderUrl: '/files.php?action=folder',   // optional: create a folder
 *     renameUrl: '/files.php?action=rename'    // optional: rename a file (keeps its extension)
 *   }
 *
 * IMPORTANT: add your own login check in authorize() before using this on a public site.
 */

declare(strict_types=1);

// ---------- settings ----------
const UPLOAD_DIR = __DIR__ . '/uploads';     // where files are stored
const PUBLIC_URL = '/uploads';                // URL of that folder
const MAX_SIZE = 10 * 1024 * 1024;            // 10 MB
const PAGE_SIZE = 100;
// SVG is left out on purpose: an SVG file can carry scripts.
const ALLOWED = [
    'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png', 'gif' => 'image/gif',
    'webp' => 'image/webp', 'avif' => 'image/avif', 'pdf' => 'application/pdf', 'zip' => 'application/zip',
    'txt' => 'text/plain',
    'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];

function authorize(): bool
{
    // Example: session_start(); return !empty($_SESSION['user_id']);
    return true;
}

// ---------- helpers ----------
function respond(int $status, array $data): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

/** Maps a virtual folder ("/blog") to a real folder inside UPLOAD_DIR; never escapes it. */
function resolve_folder(?string $virtual): array
{
    $parts = array_filter(preg_split('#[\\\\/]+#', (string)$virtual), function ($p) {
        return $p !== '' && $p !== '.' && $p !== '..';
    });
    $clean = implode('/', $parts);
    $full = rtrim(UPLOAD_DIR, '/') . ($clean === '' ? '' : '/' . $clean);
    if (!is_dir($full) && !mkdir($full, 0755, true) && !is_dir($full)) {
        respond(500, ['error' => 'Folder could not be created']);
    }
    $root = realpath(UPLOAD_DIR);
    $real = realpath($full);
    if ($root === false || $real === false || ($real !== $root && strpos($real, $root . DIRECTORY_SEPARATOR) !== 0)) {
        respond(400, ['error' => 'Invalid path']);
    }
    return [$real, '/' . $clean];
}

function file_url(string $virtualDir, string $name): string
{
    return PUBLIC_URL . ($virtualDir === '/' ? '' : $virtualDir) . '/' . rawurlencode($name);
}

function ext_of(string $name): string
{
    return strtolower(pathinfo($name, PATHINFO_EXTENSION));
}

function file_info(string $dir, string $virtualDir, string $name): array
{
    $path = $dir . '/' . $name;
    $info = [
        'url' => file_url($virtualDir, $name),
        'name' => $name,
        'size' => filesize($path),
        'type' => ALLOWED[ext_of($name)] ?? 'application/octet-stream',
        'modified' => gmdate('Y-m-d\TH:i:s\Z', filemtime($path)),
    ];
    if (strpos($info['type'], 'image/') === 0) {
        $dims = @getimagesize($path);
        if ($dims) {
            $info['width'] = $dims[0];
            $info['height'] = $dims[1];
        }
    }
    return $info;
}

/** "Yaz Kampanyası (1).JPG" -> "yaz-kampanyasi-1.jpg" */
function safe_name(string $original, string $ext): string
{
    $base = safe_base(pathinfo($original, PATHINFO_FILENAME));
    return ($base !== '' ? $base : 'file') . '.' . $ext;
}

/** "Yaz Kampanyası (1)" -> "yaz-kampanyasi-1"; no dots, slashes or control characters survive. May be "". */
function safe_base(string $text): string
{
    $base = strtr($text, ['ı' => 'i', 'İ' => 'i', 'ğ' => 'g', 'Ğ' => 'g', 'ü' => 'u', 'Ü' => 'u', 'ş' => 's', 'Ş' => 's', 'ö' => 'o', 'Ö' => 'o', 'ç' => 'c', 'Ç' => 'c']);
    if (function_exists('iconv')) {
        $converted = @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $base);
        if ($converted !== false) $base = $converted;
    }
    $base = trim(preg_replace('/[^a-z0-9]+/', '-', strtolower($base)), '-');
    return rtrim(substr($base, 0, 80), '-');
}

/** "/uploads/blog/a.jpg" -> [real folder, virtual folder, file name]; same rules for delete and rename. */
function resolve_file_url($url): array
{
    $url = is_string($url) ? $url : '';
    if (strpos($url, PUBLIC_URL . '/') !== 0) respond(400, ['error' => 'Invalid url']);
    $relative = rawurldecode((string)strtok(substr($url, strlen(PUBLIC_URL) + 1), '?#'));
    $name = basename($relative);
    if ($name === '' || $name[0] === '.' || !isset(ALLOWED[ext_of($name)])) respond(400, ['error' => 'Invalid url']);
    [$dir, $virtual] = resolve_folder(dirname('/' . $relative));
    return [$dir, $virtual, $name];
}

function json_body(): array
{
    $body = json_decode((string)file_get_contents('php://input'), true);
    return is_array($body) ? $body : [];
}

function free_name(string $dir, string $name): string
{
    $ext = pathinfo($name, PATHINFO_EXTENSION);
    $base = pathinfo($name, PATHINFO_FILENAME);
    for ($i = 0; $i < 1000; $i++) {
        $candidate = $i ? "$base-$i.$ext" : $name;
        if (!file_exists($dir . '/' . $candidate)) return $candidate;
    }
    respond(409, ['error' => 'Too many files with this name']);
}

// ---------- routes ----------
if (!authorize()) respond(403, ['error' => 'Not allowed']);

$action = $_GET['action'] ?? '';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($action === 'list' && $method === 'GET') {
    [$dir, $virtual] = resolve_folder($_GET['path'] ?? '/');
    $q = strtolower(trim((string)($_GET['q'] ?? '')));
    $page = max(1, (int)($_GET['page'] ?? 1));
    $folders = [];
    $files = [];
    foreach (scandir($dir) ?: [] as $entry) {
        if ($entry[0] === '.') continue;
        $path = $dir . '/' . $entry;
        if (is_dir($path)) {
            $folders[] = ['name' => $entry, 'path' => ($virtual === '/' ? '' : $virtual) . '/' . $entry];
        } elseif (is_file($path) && isset(ALLOWED[ext_of($entry)]) && ($q === '' || strpos(strtolower($entry), $q) !== false)) {
            $files[] = $entry;
        }
    }
    // newest first
    usort($files, function ($a, $b) use ($dir) {
        return filemtime($dir . '/' . $b) <=> filemtime($dir . '/' . $a);
    });
    $slice = array_slice($files, ($page - 1) * PAGE_SIZE, PAGE_SIZE);
    respond(200, [
        'path' => $virtual,
        'q' => $q,
        'folders' => $folders,
        'files' => array_map(function ($name) use ($dir, $virtual) {
            return file_info($dir, $virtual, $name);
        }, $slice),
        'hasMore' => $page * PAGE_SIZE < count($files),
    ]);
}

if ($action === 'upload' && $method === 'POST') {
    $file = $_FILES['file'] ?? null;
    if (!$file || !is_array($file) || ($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        $code = $file['error'] ?? UPLOAD_ERR_NO_FILE;
        respond(in_array($code, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) ? 413 : 400, ['error' => 'Upload failed']);
    }
    if ($file['size'] > MAX_SIZE) respond(413, ['error' => 'File is too large']);
    $ext = ext_of($file['name']);
    if (!isset(ALLOWED[$ext])) respond(415, ['error' => 'This file type is not allowed']);
    // Images must really be images (blocks renamed scripts)
    if (strpos(ALLOWED[$ext], 'image/') === 0 && $ext !== 'avif' && @getimagesize($file['tmp_name']) === false) {
        respond(415, ['error' => 'This file is not a valid image']);
    }
    [$dir, $virtual] = resolve_folder($_POST['path'] ?? '/');
    $name = free_name($dir, safe_name($file['name'], $ext));
    if (!move_uploaded_file($file['tmp_name'], $dir . '/' . $name)) respond(500, ['error' => 'File could not be saved']);
    @chmod($dir . '/' . $name, 0644);
    respond(200, ['file' => file_info($dir, $virtual, $name)]);
}

if ($action === 'delete' && $method === 'POST') {
    [$dir, , $name] = resolve_file_url(json_body()['url'] ?? null);
    $path = $dir . '/' . $name;
    if (!is_file($path)) respond(404, ['error' => 'File not found']);
    if (!unlink($path)) respond(500, ['error' => 'File could not be deleted']);
    respond(200, ['ok' => true]);
}

// { path: "/blog", name: "New folder" } -> { folder: { name, path } }
if ($action === 'folder' && $method === 'POST') {
    $body = json_body();
    $name = safe_base(is_string($body['name'] ?? null) ? $body['name'] : '');
    if ($name === '') respond(400, ['error' => 'Invalid folder name']);
    [$dir, $virtual] = resolve_folder(is_string($body['path'] ?? null) ? $body['path'] : '/');
    $path = $dir . '/' . $name;
    if (file_exists($path)) respond(409, ['error' => 'A folder with this name already exists.']);
    if (!@mkdir($path, 0755)) {
        respond(file_exists($path) ? 409 : 500, ['error' => file_exists($path) ? 'A folder with this name already exists.' : 'Folder could not be created']);
    }
    respond(200, ['folder' => ['name' => $name, 'path' => ($virtual === '/' ? '' : $virtual) . '/' . $name]]);
}

// { url, name: "beach" } -> { file }. The file always keeps its extension: "beach.php" on a JPG becomes "beach-php.jpg".
if ($action === 'rename' && $method === 'POST') {
    $body = json_body();
    [$dir, $virtual, $name] = resolve_file_url($body['url'] ?? null);
    if (!is_file($dir . '/' . $name)) respond(404, ['error' => 'File not found']);
    $ext = ext_of($name);
    $wanted = trim(is_string($body['name'] ?? null) ? $body['name'] : '');
    if (ext_of($wanted) === $ext) $wanted = substr($wanted, 0, -(strlen($ext) + 1));
    $base = safe_base($wanted);
    if ($base === '') respond(400, ['error' => 'Invalid file name']);
    $target = $base . '.' . $ext;
    if ($target !== $name) {
        // a case-only change (Photo.jpg -> photo.jpg) is the same file on case-insensitive disks
        if (strtolower($target) !== strtolower($name) && file_exists($dir . '/' . $target)) {
            respond(409, ['error' => 'A file with this name already exists.']);
        }
        if (!rename($dir . '/' . $name, $dir . '/' . $target)) respond(500, ['error' => 'File could not be renamed']);
    }
    clearstatcache();
    respond(200, ['file' => file_info($dir, $virtual, $target)]);
}

respond(404, ['error' => 'Unknown action']);
