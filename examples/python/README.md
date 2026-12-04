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
app.register_blueprint(wds_files.files)                       # /files/list, /files/upload, /files/delete
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024 + 64 * 1024
```

Then:

- with cookie sessions, add CSRF protection (for example Flask-WTF `CSRFProtect`) and send the token from the page:
  `fileManager: { ..., headers: { 'X-CSRFToken': token } }`;
- sanitize the posted HTML on save as well, for example with the `nh3` package.

Already handled: paths never leave `uploads/` (no `..`), allowed extension list (no SVG), 10 MB limit,
clean file names, existing files are never overwritten.

Django or FastAPI: the same three endpoints and the same JSON work; only the routing changes.
