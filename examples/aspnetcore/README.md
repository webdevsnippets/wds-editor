# ASP.NET Core example

Minimal API, .NET 8 or newer. Files are stored in `wwwroot/uploads` and served by `UseStaticFiles`.

```bash
dotnet run --project examples/aspnetcore
```

Endpoints (errors as `{ "error": "message" }`):

- `GET /files/list?path=/&q=&page=1`, `POST /files/upload` (multipart `file`, `path`), `POST /files/delete` (`{ url }`)
- `POST /files/folder` `{ path, name }` -> `{ folder: { name, path } }`; 409 if the name is taken
- `POST /files/rename` `{ url, name }` -> `{ file }`; the file always keeps its extension (`beach.php` on a JPG becomes `beach-php.jpg`), 409 if the name is taken

The last two are optional: pass `folderUrl: '/files/folder'` and `renameUrl: '/files/rename'` to `fileManager` to use them.

Copy the `files.Map...` endpoints and the helpers into your own `Program.cs`, then:

- protect them: `app.MapGroup("/files").RequireAuthorization();`
- with cookie authentication, remove `.DisableAntiforgery()` and send the token from the page:
  `fileManager: { ..., headers: { 'RequestVerificationToken': token } }`
- sanitize the posted HTML on save as well, for example with the `HtmlSanitizer` NuGet package.

Already handled: paths never leave `wwwroot/uploads` (no `..`), allowed extension list (no SVG), 10 MB limit,
clean file names, existing files are never overwritten.
