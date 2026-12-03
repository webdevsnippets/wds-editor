// WDS Editor file manager endpoints for ASP.NET Core (minimal API, .NET 8+).
// Implements the JSON contract v1:
//   fileManager: { listUrl: '/files/list', uploadUrl: '/files/upload', deleteUrl: '/files/delete' }
// Files are stored in wwwroot/uploads and served by UseStaticFiles.
//
// IMPORTANT: protect the group with .RequireAuthorization() (and antiforgery when you use cookies)
// before using this on a public site.

using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

const string PublicUrl = "/uploads";
const long MaxSize = 10 * 1024 * 1024; // 10 MB
const int PageSize = 100;
// SVG is left out on purpose: an SVG file can carry scripts.
var allowed = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
{
    [".jpg"] = "image/jpeg", [".jpeg"] = "image/jpeg", [".png"] = "image/png", [".gif"] = "image/gif",
    [".webp"] = "image/webp", [".avif"] = "image/avif", [".pdf"] = "application/pdf", [".zip"] = "application/zip",
    [".txt"] = "text/plain",
    [".docx"] = "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    [".xlsx"] = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

var root = Path.GetFullPath(Path.Combine(app.Environment.WebRootPath ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot"), "uploads"));
Directory.CreateDirectory(root);

app.UseDefaultFiles();
app.UseStaticFiles();

var files = app.MapGroup("/files"); // .RequireAuthorization();

files.MapGet("/list", (string? path, string? q, int? page) =>
{
    if (!TryResolve(path, out var dir, out var virtualPath)) return Error(400, "Invalid path");
    Directory.CreateDirectory(dir);
    var query = (q ?? "").Trim();
    var current = Math.Max(1, page ?? 1);

    var folders = new DirectoryInfo(dir).EnumerateDirectories()
        .Where(d => !d.Name.StartsWith('.'))
        .OrderBy(d => d.Name, StringComparer.OrdinalIgnoreCase)
        .Select(d => new { name = d.Name, path = (virtualPath == "/" ? "" : virtualPath) + "/" + d.Name });

    var all = new DirectoryInfo(dir).EnumerateFiles()
        .Where(f => !f.Name.StartsWith('.') && allowed.ContainsKey(f.Extension))
        .Where(f => query.Length == 0 || f.Name.Contains(query, StringComparison.OrdinalIgnoreCase))
        .OrderByDescending(f => f.LastWriteTimeUtc)
        .ToList();

    return Results.Json(new
    {
        path = virtualPath,
        q = query,
        folders,
        files = all.Skip((current - 1) * PageSize).Take(PageSize).Select(f => Describe(f, virtualPath)),
        hasMore = current * PageSize < all.Count
    });
});

files.MapPost("/upload", async (HttpRequest request) =>
{
    if (!request.HasFormContentType) return Error(400, "Expected multipart/form-data");
    var form = await request.ReadFormAsync();
    var file = form.Files.GetFile("file");
    if (file is null || file.Length == 0) return Error(400, "No file");
    if (file.Length > MaxSize) return Error(413, "File is too large");
    var ext = Path.GetExtension(file.FileName);
    if (!allowed.ContainsKey(ext)) return Error(415, "This file type is not allowed");
    if (!TryResolve(form["path"], out var dir, out var virtualPath)) return Error(400, "Invalid path");
    Directory.CreateDirectory(dir);

    var name = FreeName(dir, SafeName(file.FileName, ext.ToLowerInvariant()));
    await using (var stream = new FileStream(Path.Combine(dir, name), FileMode.CreateNew))
        await file.CopyToAsync(stream);
    return Results.Json(new { file = Describe(new FileInfo(Path.Combine(dir, name)), virtualPath) });
}).DisableAntiforgery(); // enable antiforgery (and send the token in fileManager.headers) when you use cookie auth

files.MapPost("/delete", (DeleteRequest body) =>
{
    var url = body.Url ?? "";
    if (!url.StartsWith(PublicUrl + "/", StringComparison.Ordinal)) return Error(400, "Invalid url");
    var relative = Uri.UnescapeDataString(url[(PublicUrl.Length + 1)..].Split('?', '#')[0]);
    var name = Path.GetFileName(relative);
    if (name.Length == 0 || name.StartsWith('.') || !allowed.ContainsKey(Path.GetExtension(name))) return Error(400, "Invalid url");
    if (!TryResolve(Path.GetDirectoryName("/" + relative)?.Replace('\\', '/'), out var dir, out _)) return Error(400, "Invalid url");
    var full = Path.Combine(dir, name);
    if (!File.Exists(full)) return Error(404, "File not found");
    File.Delete(full);
    return Results.Json(new { ok = true });
});

app.Run();

// ---------- helpers ----------

// Maps a virtual folder ("/blog") to a real folder inside root; never escapes root.
bool TryResolve(string? virtualPath, out string full, out string clean)
{
    var parts = (virtualPath ?? "/").Split('/', '\\').Where(p => p.Length > 0 && p != "." && p != "..");
    clean = "/" + string.Join('/', parts);
    full = Path.GetFullPath(Path.Combine(root, clean.TrimStart('/')));
    return full == root || full.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase);
}

object Describe(FileInfo f, string virtualPath) => new
{
    url = $"{PublicUrl}{(virtualPath == "/" ? "" : virtualPath)}/{Uri.EscapeDataString(f.Name)}",
    name = f.Name,
    size = f.Length,
    type = allowed.GetValueOrDefault(f.Extension, "application/octet-stream"),
    modified = f.LastWriteTimeUtc.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture)
};

// "Yaz Kampanyası (1).JPG" -> "yaz-kampanyasi-1.jpg"
static string SafeName(string original, string ext)
{
    var name = Path.GetFileNameWithoutExtension(original).Replace('ı', 'i').Replace('İ', 'I').Normalize(NormalizationForm.FormD);
    var ascii = new string(name.Where(c => CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark).ToArray());
    var slug = Regex.Replace(ascii.ToLowerInvariant(), "[^a-z0-9]+", "-").Trim('-');
    if (slug.Length == 0) slug = "file";
    return (slug.Length > 80 ? slug[..80] : slug) + ext;
}

static string FreeName(string dir, string name)
{
    var stem = Path.GetFileNameWithoutExtension(name);
    var ext = Path.GetExtension(name);
    for (var i = 0; i < 1000; i++)
    {
        var candidate = i == 0 ? name : $"{stem}-{i}{ext}";
        if (!File.Exists(Path.Combine(dir, candidate))) return candidate;
    }
    throw new InvalidOperationException("Too many files with this name");
}

static IResult Error(int status, string message) => Results.Json(new { error = message }, statusCode: status);

record DeleteRequest(string? Url);
