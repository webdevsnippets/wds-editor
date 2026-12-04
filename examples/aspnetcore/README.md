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

## AI assistant (`WdsAi.cs`)

```bash
dotnet add package Anthropic               # already in WdsFiles.csproj
set ANTHROPIC_API_KEY=...                  # or an environment variable on the server
dotnet run --project examples/aspnetcore
```

Copy `WdsAi.cs` into your project, then in `Program.cs`:

```csharp
app.MapWdsAi("/ai").RequireAuthorization().RequireRateLimiting("ai");
```

You can register the client yourself (`builder.Services.AddSingleton(new AnthropicClient())`), otherwise the
endpoint creates one that reads `ANTHROPIC_API_KEY`.

Page: `new WDSEditor(el, { ai: { url: '/ai' } })`. The editor posts `{ action, text, prompt?, language?, locale? }`;
the server adds the instructions for that action (the prompts are at the top of the file, change them freely), asks
Claude (`claude-opus-5-5`, low effort for fast answers) and streams the Markdown answer back as server-sent events
(`data: {"text": "..."}`). If a safety check declines a text, the API continues on a fallback model in the same stream
(`fallbacks: "default"`); if nothing can answer, the panel shows an error.

Before using it on a public site: allow only your own users and add a rate limit (every request costs you money),
and keep the API key in an environment variable, never in the page.
