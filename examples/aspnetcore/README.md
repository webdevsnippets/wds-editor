# ASP.NET Core example

Minimal API, .NET 8 or newer. Files are stored in `wwwroot/uploads` and served by `UseStaticFiles`.

```bash
dotnet run --project examples/aspnetcore
```

Copy the three `files.Map...` endpoints and the helpers into your own `Program.cs`, then:

- protect them: `app.MapGroup("/files").RequireAuthorization();`
- with cookie authentication, remove `.DisableAntiforgery()` and send the token from the page:
  `fileManager: { ..., headers: { 'RequestVerificationToken': token } }`
- sanitize the posted HTML on save as well, for example with the `HtmlSanitizer` NuGet package.

Already handled: paths never leave `wwwroot/uploads` (no `..`), allowed extension list (no SVG), 10 MB limit,
clean file names, existing files are never overwritten.
