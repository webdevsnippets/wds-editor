"""Contract tests for app.py: python -m unittest test_app"""

import io
import os
import shutil
import tempfile
import unittest
from pathlib import Path

ROOT = Path(tempfile.mkdtemp(prefix="wds-files-"))
os.environ["WDS_UPLOAD_DIR"] = str(ROOT)

import app as wds  # noqa: E402  (reads WDS_UPLOAD_DIR on import)


class ContractTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = wds.create_app().test_client()

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(ROOT, ignore_errors=True)

    def upload(self, name, content, path="/blog"):
        data = {"file": (io.BytesIO(content if isinstance(content, bytes) else content.encode()), name), "path": path}
        return self.client.post("/files/upload", data=data, content_type="multipart/form-data")

    def test_1_upload_clean_unique_names(self):
        first = self.upload("Yaz Kampanyası (1).TXT", "hello")
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.json["file"]["url"], "/uploads/blog/yaz-kampanyasi-1.txt")
        self.assertEqual(first.json["file"]["size"], 5)
        self.assertEqual(first.json["file"]["type"], "text/plain")
        second = self.upload("Yaz Kampanyası (1).txt", "again")
        self.assertEqual(second.json["file"]["name"], "yaz-kampanyasi-1-1.txt")

    def test_2_list_contract(self):
        root = self.client.get("/files/list").json
        self.assertEqual(root["path"], "/")
        self.assertEqual(root["folders"], [{"name": "blog", "path": "/blog"}])
        blog = self.client.get("/files/list?path=/blog&q=kampanya").json
        self.assertEqual(sorted(f["name"] for f in blog["files"]), ["yaz-kampanyasi-1-1.txt", "yaz-kampanyasi-1.txt"])
        self.assertEqual(blog["q"], "kampanya")
        self.assertFalse(blog["hasMore"])
        self.assertTrue(blog["files"][0]["modified"].endswith("Z"))

    def test_3_serves_files_with_nosniff(self):
        res = self.client.get("/uploads/blog/yaz-kampanyasi-1.txt")
        self.assertEqual(res.data, b"hello")
        self.assertEqual(res.headers["X-Content-Type-Options"], "nosniff")
        res.close()

    def test_4_rejects_bad_types_big_files_and_path_tricks(self):
        self.assertEqual(self.upload("shell.php", "<?php").status_code, 415)
        self.assertEqual(self.upload("logo.svg", "<svg/>").status_code, 415)
        big = self.upload("big.txt", b"x" * (wds.MAX_SIZE + 1))
        self.assertEqual(big.status_code, 413)
        self.assertFalse((ROOT / "blog" / "big.txt").exists())
        escaped = self.upload("a.txt", "x", path="/../../outside")
        self.assertEqual(escaped.json["file"]["url"], "/uploads/outside/a.txt")
        self.assertTrue((ROOT / "outside" / "a.txt").exists())
        self.assertGreaterEqual(self.client.post("/files/delete", json={"url": "/uploads/../app.py"}).status_code, 400)
        self.assertEqual(self.client.get("/uploads/../app.py").status_code, 404)
        self.assertEqual(self.client.get("/uploads/blog/../../app.py").status_code, 404)

    def test_5_delete(self):
        res = self.client.post("/files/delete", json={"url": "/uploads/blog/yaz-kampanyasi-1-1.txt"})
        self.assertEqual(res.json, {"ok": True})
        self.assertFalse((ROOT / "blog" / "yaz-kampanyasi-1-1.txt").exists())
        missing = self.client.post("/files/delete", json={"url": "/uploads/blog/nope.txt"})
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(missing.json["error"], "File not found")

    def test_6_authorize(self):
        original = wds.authorize
        wds.authorize = lambda: False
        try:
            res = self.client.get("/files/list")
            self.assertEqual(res.status_code, 403)
            self.assertEqual(res.json["error"], "Not allowed")
            self.assertEqual(self.client.post("/files/folder", json={"path": "/", "name": "locked"}).status_code, 403)
            self.assertEqual(self.client.post("/files/rename", json={"url": "/uploads/blog/yaz-kampanyasi-1.txt", "name": "x"}).status_code, 403)
            self.assertFalse((ROOT / "locked").exists())
        finally:
            wds.authorize = original

    def test_7_create_folder(self):
        res = self.client.post("/files/folder", json={"path": "/blog", "name": "Yeni Klasör"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json, {"folder": {"name": "yeni-klasor", "path": "/blog/yeni-klasor"}})
        self.assertTrue((ROOT / "blog" / "yeni-klasor").is_dir())
        listed = self.client.get("/files/list?path=/blog").json["folders"]
        self.assertEqual(listed, [{"name": "yeni-klasor", "path": "/blog/yeni-klasor"}])
        again = self.client.post("/files/folder", json={"path": "/blog", "name": "yeni klasor"})
        self.assertEqual(again.status_code, 409)
        self.assertEqual(again.json["error"], "A folder with this name already exists.")
        (ROOT / "notes").write_text("x")  # a file with that name also blocks it
        self.assertEqual(self.client.post("/files/folder", json={"path": "/", "name": "Notes"}).status_code, 409)
        for bad in ("..", "  ", "/", "", None):
            self.assertEqual(self.client.post("/files/folder", json={"path": "/", "name": bad}).status_code, 400, bad)
        escaped = self.client.post("/files/folder", json={"path": "/../../", "name": "evil"})
        self.assertEqual(escaped.json["folder"]["path"], "/evil")
        self.assertTrue((ROOT / "evil").is_dir())

    def test_8_rename_keeps_extension(self):
        self.upload("photo.txt", "photo")
        res = self.client.post("/files/rename", json={"url": "/uploads/blog/photo.txt", "name": "Plaj Fotoğrafı"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json["file"]["url"], "/uploads/blog/plaj-fotografi.txt")
        self.assertEqual(res.json["file"]["size"], 5)
        self.assertFalse((ROOT / "blog" / "photo.txt").exists())
        same = self.client.post("/files/rename", json={"url": res.json["file"]["url"], "name": "beach.TXT"}).json
        self.assertEqual(same["file"]["name"], "beach.txt")
        trick = self.client.post("/files/rename", json={"url": same["file"]["url"], "name": "beach.php"}).json
        self.assertEqual(trick["file"]["name"], "beach-php.txt")
        unchanged = self.client.post("/files/rename", json={"url": "/uploads/blog/beach-php.txt", "name": "beach-php"})
        self.assertEqual(unchanged.status_code, 200)
        self.assertEqual(unchanged.json["file"]["url"], "/uploads/blog/beach-php.txt")

    def test_9_rename_errors(self):
        self.upload("taken.txt", "taken")
        self.upload("mine.txt", "mine")
        conflict = self.client.post("/files/rename", json={"url": "/uploads/blog/mine.txt", "name": "taken"})
        self.assertEqual(conflict.status_code, 409)
        self.assertEqual(conflict.json["error"], "A file with this name already exists.")
        self.assertTrue((ROOT / "blog" / "mine.txt").exists())
        missing = self.client.post("/files/rename", json={"url": "/uploads/blog/nope.txt", "name": "x"})
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(missing.json["error"], "File not found")
        self.assertEqual(self.client.post("/files/rename", json={"url": "/uploads/blog/mine.txt", "name": "..."}).status_code, 400)
        self.assertEqual(self.client.post("/files/rename", json={"url": "/elsewhere/a.txt", "name": "x"}).status_code, 400)
        self.assertGreaterEqual(self.client.post("/files/rename", json={"url": "/uploads/../app.py", "name": "x"}).status_code, 400)
        self.assertTrue((ROOT / "blog" / "mine.txt").exists())


if __name__ == "__main__":
    unittest.main()
