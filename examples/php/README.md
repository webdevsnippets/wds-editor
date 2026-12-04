# PHP example

- `files.php`: file manager endpoints, PHP 7.4+, no dependencies.
- `ai.php`: AI assistant endpoint, PHP 8.1+, the Anthropic PHP SDK.

```bash
cd examples/php
composer install                       # only needed for ai.php
ANTHROPIC_API_KEY=... php -S localhost:8000
```

```js
new WDSEditor(el, {
  fileManager: { listUrl: '/files.php?action=list', uploadUrl: '/files.php?action=upload', deleteUrl: '/files.php?action=delete' },
  ai: { url: '/ai.php' }
});
```

## AI assistant (`ai.php`)

The editor posts `{ action, text, prompt?, language?, locale? }`; the script adds the instructions for that action,
asks Claude (`claude-opus-5-5`) and streams the Markdown answer back as server-sent events. The prompts are in the
`ACTIONS` list at the top: change them freely.

Before using it on a public site:

- put your login check in `authorize()` and add a rate limit: every request costs you money;
- keep the API key in an environment variable, never in the page or the repository;
- turn off buffering for the script so the answer streams: `output_buffering=Off` and `zlib.output_compression=Off`
  (php.ini or `.user.ini`); behind nginx the script already sends `X-Accel-Buffering: no`.

`ai.php` was written against the SDK's documented classes but is not tested by this project (there is no PHP on the
build machine). The Node, Python and ASP.NET Core versions are tested.
