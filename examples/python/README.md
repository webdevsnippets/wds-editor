# Python (Flask) example

Flask 3, Python 3.9 or newer. Files are stored in `uploads/` and served under `/uploads`.

```bash
cd examples/python
pip install -r requirements.txt
python app.py                    # http://localhost:5000
python -m unittest test_app      # the contract tests
```

Copy `app.py` into your project as `wds_files.py` and register its blueprint:

```python
import wds_files

wds_files.authorize = lambda: current_user.is_authenticated   # your login check (Flask-Login)
app.register_blueprint(wds_files.files)                       # /files/list, /files/upload, /files/delete, /files/folder, /files/rename
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024 + 64 * 1024
```

Endpoints (errors as `{ "error": "message" }`):

- `GET /files/list?path=/&q=&page=1`, `POST /files/upload` (multipart `file`, `path`), `POST /files/delete` (`{ url }`)
- `POST /files/folder` `{ path, name }` -> `{ folder: { name, path } }`; 409 if the name is taken
- `POST /files/rename` `{ url, name }` -> `{ file }`; the file always keeps its extension (`beach.php` on a JPG becomes `beach-php.jpg`), 409 if the name is taken

The last two are optional: pass `folderUrl: '/files/folder'` and `renameUrl: '/files/rename'` to `fileManager` to use them.

Then:

- with cookie sessions, add CSRF protection (for example Flask-WTF `CSRFProtect`) and send the token from the page:
  `fileManager: { ..., headers: { 'X-CSRFToken': token } }`;
- sanitize the posted HTML on save as well, for example with the `nh3` package.

Already handled: paths never leave `uploads/` (no `..`), allowed extension list (no SVG), 10 MB limit,
clean file names, existing files are never overwritten.

Django or FastAPI: the same endpoints and the same JSON work; only the routing changes.

## AI assistant (`wds_ai.py`)

```bash
pip install -r requirements.txt            # flask, anthropic
ANTHROPIC_API_KEY=... python app.py
python -m unittest test_ai                 # runs against a fake API, no key or cost
```

```python
import wds_ai
wds_ai.authorize = lambda: current_user.is_authenticated
app.register_blueprint(wds_ai.ai)          # POST /ai
```

Page: `new WDSEditor(el, { ai: { url: '/ai' } })`. The editor posts `{ action, text, prompt?, language?, locale? }`;
the server adds the instructions for that action (the prompts are at the top of the file, change them freely), asks
Claude (`claude-opus-5-5`, low effort for fast answers) and streams the Markdown answer back as server-sent events
(`data: {"text": "..."}`). If a safety check declines a text, the API continues on a fallback model in the same stream
(`fallbacks: "default"`); if nothing can answer, the panel shows an error.

Before using it on a public site: allow only your own users and add a rate limit (every request costs you money),
and keep the API key in an environment variable, never in the page.
