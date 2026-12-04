// WDS Editor file manager endpoints for Node.js 18+ (no dependencies).
// Implements the JSON contract v1: GET list, POST upload (multipart), POST delete (JSON),
// plus the optional POST folder and POST rename (JSON) endpoints.
// Works as plain node:http handler, Express / Connect middleware or Vite dev-server middleware.
//
//   import { createFileHandler } from './wds-files.mjs';
//   const files = createFileHandler({ root: './uploads', publicUrl: '/uploads', apiBase: '/files' });
//   app.use(files);   // Express
//
// IMPORTANT: add your own authentication in `authorize` before using this on a public site.

import { promises as fs, createReadStream } from 'node:fs';
import path from 'node:path';

const DEFAULT_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'pdf', 'zip', 'txt', 'docx', 'xlsx'];
// SVG is left out on purpose: an SVG file can carry scripts.

const MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  pdf: 'application/pdf', zip: 'application/zip', txt: 'text/plain; charset=utf-8',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};

/**
 * @param {object} options
 * @param {string} options.root        Folder that holds the files.
 * @param {string} [options.publicUrl] URL where that folder is served. Default "/uploads".
 * @param {string} [options.apiBase]   Prefix of the API routes. Default "/files"
 *                                     (/files/list, /files/upload, /files/delete, /files/folder, /files/rename).
 * @param {boolean} [options.serveFiles] Also serve the files under publicUrl (handy without Express static). Default true.
 * @param {number} [options.maxSize]   Upload limit in bytes. Default 10 MB.
 * @param {string[]} [options.extensions] Allowed extensions (lower case, no dot).
 * @param {number} [options.pageSize]  Files per page. Default 100.
 * @param {(req) => boolean | Promise<boolean>} [options.authorize] Return false to answer 403. Default: allow.
 */
export function createFileHandler(options) {
  const root = path.resolve(options.root);
  const publicUrl = (options.publicUrl ?? '/uploads').replace(/\/$/, '');
  const apiBase = (options.apiBase ?? '/files').replace(/\/$/, '');
  const serveFiles = options.serveFiles ?? true;
  const maxSize = options.maxSize ?? 10 * 1024 * 1024;
  const extensions = new Set(options.extensions ?? DEFAULT_EXTENSIONS);
  const pageSize = options.pageSize ?? 100;
  const authorize = options.authorize ?? (() => true);

  /** Maps a virtual folder ("/blog") to a real folder inside root; never escapes root. */
  function resolveFolder(virtual) {
    const clean = String(virtual || '/').split(/[\\/]+/).filter((p) => p && p !== '.' && p !== '..').join('/');
    const full = path.resolve(root, clean);
    if (full !== root && !full.startsWith(root + path.sep)) throw httpError(400, 'Invalid path');
    return { full, virtual: '/' + clean };
  }

  const fileUrl = (virtualDir, name) => `${publicUrl}${virtualDir === '/' ? '' : virtualDir}/${encodeURIComponent(name)}`;

  async function list(url, res) {
    const { full, virtual } = resolveFolder(url.searchParams.get('path'));
    const q = (url.searchParams.get('q') || '').toLowerCase();
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
    await fs.mkdir(full, { recursive: true });
    const entries = await fs.readdir(full, { withFileTypes: true });
    const folders = entries
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => ({ name: e.name, path: (virtual === '/' ? '' : virtual) + '/' + e.name }));
    const files = [];
    for (const e of entries) {
      if (!e.isFile() || e.name.startsWith('.')) continue;
      const ext = extOf(e.name);
      if (!extensions.has(ext)) continue;
      if (q && !e.name.toLowerCase().includes(q)) continue;
      const stat = await fs.stat(path.join(full, e.name));
      files.push({
        url: fileUrl(virtual, e.name),
        name: e.name,
        size: stat.size,
        type: (MIME[ext] || 'application/octet-stream').split(';')[0],
        modified: stat.mtime.toISOString()
      });
    }
    files.sort((a, b) => b.modified.localeCompare(a.modified));
    const slice = files.slice((page - 1) * pageSize, page * pageSize);
    json(res, 200, { path: virtual, q, folders, files: slice, hasMore: page * pageSize < files.length });
  }

  async function upload(req, res) {
    const length = Number(req.headers['content-length'] || 0);
    if (length > maxSize + 64 * 1024) throw httpError(413, 'File is too large');
    const request = new Request('http://local' + req.url, { method: 'POST', headers: req.headers, body: req, duplex: 'half' });
    let form;
    try {
      form = await request.formData();
    } catch {
      throw httpError(400, 'Expected multipart/form-data');
    }
    const file = form.get('file');
    if (!file || typeof file === 'string') throw httpError(400, 'No file');
    if (file.size > maxSize) throw httpError(413, 'File is too large');
    const ext = extOf(file.name);
    if (!extensions.has(ext)) throw httpError(415, 'This file type is not allowed');

    const { full, virtual } = resolveFolder(form.get('path'));
    await fs.mkdir(full, { recursive: true });
    const name = await freeName(full, safeName(file.name, ext));
    await fs.writeFile(path.join(full, name), Buffer.from(await file.arrayBuffer()), { flag: 'wx' });
    const stat = await fs.stat(path.join(full, name));
    json(res, 200, {
      file: { url: fileUrl(virtual, name), name, size: stat.size, type: MIME[ext].split(';')[0], modified: stat.mtime.toISOString() }
    });
  }

  async function remove(req, res) {
    const body = await readJson(req);
    const { full, name } = resolveFileUrl(body.url);
    try {
      await fs.unlink(path.join(full, name));
    } catch (error) {
      if (error.code === 'ENOENT') throw httpError(404, 'File not found');
      throw error;
    }
    json(res, 200, { ok: true });
  }

  /** Creates a folder: { path: "/blog", name: "New folder" } -> { folder: { name, path } } */
  async function createFolder(req, res) {
    const body = await readJson(req);
    const name = safeBase(typeof body.name === 'string' ? body.name : '');
    if (!name) throw httpError(400, 'Invalid folder name');
    const { full, virtual } = resolveFolder(typeof body.path === 'string' ? body.path : '/');
    await fs.mkdir(full, { recursive: true });
    try {
      await fs.mkdir(path.join(full, name)); // fails with EEXIST for an existing folder or file
    } catch (error) {
      if (error.code === 'EEXIST') throw httpError(409, 'A folder with this name already exists.');
      throw error;
    }
    json(res, 200, { folder: { name, path: (virtual === '/' ? '' : virtual) + '/' + name } });
  }

  /** Renames a file: { url, name: "beach" } -> { file: {...} }. The original extension is always kept. */
  async function rename(req, res) {
    const body = await readJson(req);
    const { full, virtual, name } = resolveFileUrl(body.url);
    const ext = extOf(name);
    if (!extensions.has(ext)) throw httpError(400, 'Invalid url');
    const current = path.join(full, name);
    const stat = await fs.stat(current).catch(() => null);
    if (!stat?.isFile()) throw httpError(404, 'File not found');

    // "beach.jpg" -> "beach", but "beach.php" stays "beach.php" and becomes "beach-php.jpg"
    let wanted = typeof body.name === 'string' ? body.name.trim() : '';
    if (extOf(wanted) === ext) wanted = wanted.slice(0, -(ext.length + 1));
    const base = safeBase(wanted);
    if (!base) throw httpError(400, 'Invalid file name');
    const target = `${base}.${ext}`;

    if (target !== name) {
      // a case-only change (Photo.jpg -> photo.jpg) is the same file on case-insensitive disks
      const exists = target.toLowerCase() !== name.toLowerCase() && (await fs.stat(path.join(full, target)).catch(() => null));
      if (exists) throw httpError(409, 'A file with this name already exists.');
      await fs.rename(current, path.join(full, target));
    }
    const info = await fs.stat(path.join(full, target));
    json(res, 200, {
      file: { url: fileUrl(virtual, target), name: target, size: info.size, type: MIME[ext].split(';')[0], modified: info.mtime.toISOString() }
    });
  }

  /** "/uploads/blog/a.jpg" -> the real folder, its virtual path and the file name (same rules as delete). */
  function resolveFileUrl(value) {
    const url = typeof value === 'string' ? value : '';
    if (!url.startsWith(publicUrl + '/')) throw httpError(400, 'Invalid url');
    let relative;
    try {
      relative = decodeURIComponent(url.slice(publicUrl.length + 1).split(/[?#]/)[0]);
    } catch {
      throw httpError(400, 'Invalid url');
    }
    const { full, virtual } = resolveFolder(path.posix.dirname('/' + relative));
    const name = path.posix.basename(relative);
    if (!name || name.startsWith('.')) throw httpError(400, 'Invalid url');
    return { full, virtual, name };
  }

  async function serve(pathname, res) {
    const relative = decodeURIComponent(pathname.slice(publicUrl.length + 1));
    const { full } = resolveFolder(path.posix.dirname('/' + relative));
    const name = path.posix.basename(relative);
    const ext = extOf(name);
    if (!name || name.startsWith('.') || !extensions.has(ext)) throw httpError(404, 'Not found');
    const file = path.join(full, name);
    const stat = await fs.stat(file).catch(() => null);
    if (!stat?.isFile()) throw httpError(404, 'Not found');
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=3600'
    });
    createReadStream(file).pipe(res);
  }

  return async function wdsFiles(req, res, next) {
    const url = new URL(req.url, 'http://local');
    const route = url.pathname;
    try {
      if (serveFiles && req.method === 'GET' && route.startsWith(publicUrl + '/')) return await serve(route, res);
      const known =
        (req.method === 'GET' && route === `${apiBase}/list`) ||
        (req.method === 'POST' && ['upload', 'delete', 'folder', 'rename'].some((r) => route === `${apiBase}/${r}`));
      if (!known) return next ? next() : json(res, 404, { error: 'Not found' });
      if (!(await authorize(req))) throw httpError(403, 'Not allowed');
      if (route.endsWith('/list')) return await list(url, res);
      if (route.endsWith('/upload')) return await upload(req, res);
      if (route.endsWith('/folder')) return await createFolder(req, res);
      if (route.endsWith('/rename')) return await rename(req, res);
      return await remove(req, res);
    } catch (error) {
      const status = error.status || 500;
      if (status === 500) console.error('[wds-files]', error);
      json(res, status, { error: status === 500 ? 'Server error' : error.message });
    }
  };
}

function extOf(name) {
  return (/\.([a-z0-9]+)$/i.exec(name)?.[1] || '').toLowerCase();
}

/** "Yaz Kampanyası (1).JPG" -> "yaz-kampanyasi-1.jpg" */
function safeName(original, ext) {
  return `${safeBase(original.replace(/\.[^.]*$/, '')) || 'file'}.${ext}`;
}

/** "Yaz Kampanyası (1)" -> "yaz-kampanyasi-1"; no dots, slashes or control characters survive. May be "". */
function safeBase(text) {
  return String(text)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');
}

async function freeName(dir, name) {
  const dot = name.lastIndexOf('.');
  for (let i = 0; i < 1000; i++) {
    const candidate = i ? `${name.slice(0, dot)}-${i}${name.slice(dot)}` : name;
    try {
      await fs.access(path.join(dir, candidate));
    } catch {
      return candidate;
    }
  }
  throw httpError(409, 'Too many files with this name');
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 64 * 1024) throw httpError(413, 'Body too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw httpError(400, 'Invalid JSON');
  }
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}
