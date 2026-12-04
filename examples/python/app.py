"""WDS Editor file manager endpoints for Python (Flask 3).

Implements the JSON contract v1:

    fileManager: { listUrl: '/files/list', uploadUrl: '/files/upload', deleteUrl: '/files/delete' }

Run:  pip install -r requirements.txt  &&  python app.py   ->  http://localhost:5000
Files are stored in ./uploads and served under /uploads.

IMPORTANT: add your own login check in authorize() (and CSRF protection when you use cookies)
before using this on a public site.
"""

from __future__ import annotations

import os
import re
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote, unquote

from flask import Blueprint, Flask, abort, jsonify, request, send_from_directory

UPLOAD_DIR = Path(os.environ.get("WDS_UPLOAD_DIR", Path(__file__).parent / "uploads")).resolve()
PUBLIC_URL = "/uploads"
MAX_SIZE = 10 * 1024 * 1024  # 10 MB
PAGE_SIZE = 100
# SVG is left out on purpose: an SVG file can carry scripts.
ALLOWED = {
    "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "gif": "image/gif",
    "webp": "image/webp", "avif": "image/avif", "pdf": "application/pdf", "zip": "application/zip",
    "txt": "text/plain",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}


class ApiError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def authorize() -> bool:
    # Example with Flask-Login: return current_user.is_authenticated
    return True


files = Blueprint("wds_files", __name__, url_prefix="/files")


@files.before_request
def check_access():
    if not authorize():
        raise ApiError(403, "Not allowed")


@files.errorhandler(ApiError)
def api_error(error: ApiError):
    return jsonify(error=str(error)), error.status


@files.after_request
def no_store(response):
    response.headers["Cache-Control"] = "no-store"
    return response


def resolve_folder(virtual: str | None) -> tuple[Path, str]:
    """Maps a virtual folder ("/blog") to a real folder inside UPLOAD_DIR; never escapes it."""
    parts = [p for p in re.split(r"[\\/]+", virtual or "/") if p not in ("", ".", "..")]
    full = UPLOAD_DIR.joinpath(*parts).resolve()
    if full != UPLOAD_DIR and UPLOAD_DIR not in full.parents:
        raise ApiError(400, "Invalid path")
    return full, "/" + "/".join(parts)


def ext_of(name: str) -> str:
    match = re.search(r"\.([a-z0-9]+)$", name, re.IGNORECASE)
    return match.group(1).lower() if match else ""


def describe(path: Path, virtual: str) -> dict:
    stat = path.stat()
    return {
        "url": f"{PUBLIC_URL}{'' if virtual == '/' else virtual}/{quote(path.name)}",
        "name": path.name,
        "size": stat.st_size,
        "type": ALLOWED.get(ext_of(path.name), "application/octet-stream"),
        "modified": datetime.fromtimestamp(stat.st_mtime, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


def safe_name(original: str, ext: str) -> str:
    """'Yaz Kampanyası (1).JPG' -> 'yaz-kampanyasi-1.jpg'"""
    base = re.sub(r"\.[^.]*$", "", original).replace("ı", "i").replace("İ", "I")
    base = unicodedata.normalize("NFKD", base).encode("ascii", "ignore").decode()
    base = re.sub(r"[^a-z0-9]+", "-", base.lower()).strip("-")[:80]
    return f"{base or 'file'}.{ext}"


def free_name(folder: Path, name: str) -> str:
    stem, dot, ext = name.rpartition(".")
    for i in range(1000):
        candidate = name if i == 0 else f"{stem}-{i}{dot}{ext}"
        if not (folder / candidate).exists():
            return candidate
    raise ApiError(409, "Too many files with this name")


@files.get("/list")
def list_files():
    folder, virtual = resolve_folder(request.args.get("path"))
    folder.mkdir(parents=True, exist_ok=True)
    q = request.args.get("q", "").strip().lower()
    try:
        page = max(1, int(request.args.get("page", "1")))
    except ValueError:
        page = 1
    entries = [e for e in folder.iterdir() if not e.name.startswith(".")]
    folders = [
        {"name": e.name, "path": f"{'' if virtual == '/' else virtual}/{e.name}"}
        for e in sorted((e for e in entries if e.is_dir()), key=lambda e: e.name.lower())
    ]
    found = [
        e for e in entries
        if e.is_file() and ext_of(e.name) in ALLOWED and (not q or q in e.name.lower())
    ]
    found.sort(key=lambda e: e.stat().st_mtime, reverse=True)
    window = found[(page - 1) * PAGE_SIZE: page * PAGE_SIZE]
    return jsonify(
        path=virtual, q=q, folders=folders,
        files=[describe(e, virtual) for e in window],
        hasMore=page * PAGE_SIZE < len(found),
    )


@files.post("/upload")
def upload():
    file = request.files.get("file")
    if file is None or not file.filename:
        raise ApiError(400, "No file")
    ext = ext_of(file.filename)
    if ext not in ALLOWED:
        raise ApiError(415, "This file type is not allowed")
    folder, virtual = resolve_folder(request.form.get("path"))
    folder.mkdir(parents=True, exist_ok=True)
    name = free_name(folder, safe_name(file.filename, ext))
    target = folder / name
    # "xb" never overwrites; the size is checked while writing so a big file never fills the disk
    written = 0
    with open(target, "xb") as out:
        while chunk := file.stream.read(64 * 1024):
            written += len(chunk)
            if written > MAX_SIZE:
                break
            out.write(chunk)
    if written > MAX_SIZE:
        target.unlink(missing_ok=True)
        raise ApiError(413, "File is too large")
    if written == 0:
        target.unlink(missing_ok=True)
        raise ApiError(400, "No file")
    return jsonify(file=describe(target, virtual))


@files.post("/delete")
def delete():
    body = request.get_json(silent=True) or {}
    url = body.get("url") if isinstance(body.get("url"), str) else ""
    if not url.startswith(PUBLIC_URL + "/"):
        raise ApiError(400, "Invalid url")
    relative = unquote(re.split(r"[?#]", url[len(PUBLIC_URL) + 1:])[0])
    directory, _, name = relative.rpartition("/")
    if not name or name.startswith(".") or ext_of(name) not in ALLOWED:
        raise ApiError(400, "Invalid url")
    folder, _ = resolve_folder(directory)
    target = folder / name
    if not target.is_file():
        raise ApiError(404, "File not found")
    target.unlink()
    return jsonify(ok=True)


def create_app() -> Flask:
    app = Flask(__name__, static_folder=None)
    # Flask rejects bigger requests with 413 before the view runs
    app.config["MAX_CONTENT_LENGTH"] = MAX_SIZE + 64 * 1024
    app.register_blueprint(files)

    @app.errorhandler(413)
    def too_large(_error):
        return jsonify(error="File is too large"), 413

    @app.get("/uploads/<path:name>")
    def uploaded(name: str):
        if ext_of(name) not in ALLOWED:
            abort(404)
        response = send_from_directory(UPLOAD_DIR, name)
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    @app.get("/")
    def index():
        return send_from_directory(Path(__file__).parent, "index.html")

    return app


if __name__ == "__main__":
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    create_app().run(port=int(os.environ.get("PORT", "5000")), debug=False)
