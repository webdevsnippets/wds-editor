"""Tests for wds_ai.py against a fake Anthropic API on localhost (no key, no cost): python -m unittest test_ai"""

import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import anthropic
from flask import Flask

import wds_ai

STATE = {"refuse": False, "status": 200, "last": None}


class FakeApi(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        STATE["last"] = {"headers": dict(self.headers), "body": body}
        if STATE["status"] != 200:
            self.send_response(STATE["status"])
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"type":"error","error":{"type":"rate_limit_error","message":"slow down"}}')
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()

        def event(kind, data):
            self.wfile.write(f"event: {kind}\ndata: {json.dumps({'type': kind, **data})}\n\n".encode())

        event("message_start", {"message": {
            "id": "m1", "type": "message", "role": "assistant", "model": wds_ai.MODEL, "content": [],
            "stop_reason": None, "stop_sequence": None, "usage": {"input_tokens": 5, "output_tokens": 0}}})
        if not STATE["refuse"]:
            event("content_block_start", {"index": 0, "content_block": {"type": "text", "text": ""}})
            for piece in ["Hello ", "**world**", "."]:
                event("content_block_delta", {"index": 0, "delta": {"type": "text_delta", "text": piece}})
            event("content_block_stop", {"index": 0})
        event("message_delta", {"delta": {"stop_reason": "refusal" if STATE["refuse"] else "end_turn", "stop_sequence": None},
                                "usage": {"output_tokens": 3}})
        event("message_stop", {})


class AiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), FakeApi)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        wds_ai._client = anthropic.Anthropic(api_key="test", base_url=f"http://127.0.0.1:{cls.server.server_port}", max_retries=0)
        app = Flask(__name__)
        app.register_blueprint(wds_ai.ai)
        cls.client = app.test_client()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        wds_ai._client = None

    def setUp(self):
        STATE.update(refuse=False, status=200, last=None)

    def test_streams_the_answer(self):
        response = self.client.post("/ai", json={"action": "improve", "text": "helo wrld", "locale": "tr"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.mimetype, "text/event-stream")
        chunks = [line[6:] for line in response.get_data(as_text=True).split("\n") if line.startswith("data: ")]
        self.assertEqual(chunks[-1], "[DONE]")
        self.assertEqual("".join(json.loads(c)["text"] for c in chunks[:-1]), "Hello **world**.")
        sent = STATE["last"]["body"]
        self.assertEqual(sent["model"], "claude-opus-5-5")
        self.assertEqual(sent["fallbacks"], "default")
        self.assertIn("server-side-fallback-2026-07-01", STATE["last"]["headers"].get("anthropic-beta", ""))
        self.assertIn("<text>\nhelo wrld\n</text>", sent["messages"][0]["content"])
        self.assertIn('"tr"', sent["messages"][0]["content"])

    def test_rejects_bad_input(self):
        self.assertEqual(self.client.post("/ai", json={"action": "hack", "text": "x"}).status_code, 400)
        self.assertEqual(self.client.post("/ai", json={"action": "translate", "text": "x"}).status_code, 400)
        self.assertEqual(self.client.post("/ai", json={"action": "custom", "text": "x"}).status_code, 400)
        self.assertEqual(self.client.post("/ai", json={"action": "fix", "text": "x" * 12001}).status_code, 413)
        self.assertIsNone(STATE["last"])

    def test_custom_without_text(self):
        response = self.client.post("/ai", json={"action": "custom", "text": "", "prompt": "Write a slogan"})
        self.assertEqual(response.status_code, 200)
        self.assertIn("There is no text yet", STATE["last"]["body"]["messages"][0]["content"])

    def test_refusal_and_api_errors(self):
        STATE["refuse"] = True
        response = self.client.post("/ai", json={"action": "fix", "text": "x"})
        self.assertEqual(response.status_code, 422)
        STATE.update(refuse=False, status=429)
        response = self.client.post("/ai", json={"action": "fix", "text": "x"})
        self.assertEqual(response.status_code, 429)
        self.assertIn("error", response.get_json())


if __name__ == "__main__":
    unittest.main()
