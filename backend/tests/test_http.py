"""Request-level tests for the local HTTP API."""
import http.client
import json
import threading
import unittest
from pathlib import Path
from urllib.parse import urlsplit

import sys

BACKEND = Path(__file__).resolve().parents[1]
ROOT = BACKEND.parent
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

import server  # noqa: E402


def read_contract(name):
    return json.loads((ROOT / "contract" / f"{name}.json").read_text(encoding="utf-8"))


class LocalApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = server.make_server("127.0.0.1", 0)
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.thread.join(timeout=5)

    def request(self, method, path, body=None, content_type="application/json",
                raw=False, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        payload = body
        if raw:
            if isinstance(body, str):
                payload = body.encode("utf-8")
        elif body is not None:
            payload = json.dumps(body).encode("utf-8")
        request_headers = dict(headers or {})
        if content_type is not None:
            request_headers["Content-Type"] = content_type
        connection.request(method, path, body=payload, headers=request_headers)
        response = connection.getresponse()
        data = response.read()
        response_headers = {key.lower(): value for key, value in response.getheaders()}
        connection.close()
        return response.status, response_headers, data

    def json_request(self, method, path, body=None, **kwargs):
        status, headers, data = self.request(method, path, body, **kwargs)
        self.assertEqual(headers.get("content-type"),
                         "application/json; charset=utf-8")
        return status, json.loads(data.decode("utf-8"))

    def test_health(self):
        status, body = self.json_request("GET", "/api/health")
        self.assertEqual(status, 200)
        self.assertEqual(body, {"ok": True, "mode": "local"})

    def test_plan_fixture(self):
        payload = read_contract("plan-request")
        status, body = self.json_request("POST", "/api/plan", payload)
        self.assertEqual(status, 200)
        self.assertEqual(body, read_contract("plan-response"))

    def test_score_fixture(self):
        planned = read_contract("plan-response")
        payload = read_contract("score-request")
        payload.update({key: planned[key] for key in ("original", "revised")})
        status, body = self.json_request("POST", "/api/score", payload)
        self.assertEqual(status, 200)
        self.assertEqual(body, read_contract("score-response"))

    def test_weekend_fixture(self):
        planned = read_contract("plan-response")
        payload = read_contract("weekend-request")
        payload.update({key: planned[key] for key in ("original", "revised")})
        status, body = self.json_request("POST", "/api/score", payload)
        self.assertEqual(status, 200)
        self.assertEqual(body, read_contract("weekend-response"))

    def test_all_free_plan(self):
        status, body = self.json_request("POST", "/api/plan",
                                         {"weeks": [[], [], [], []]})
        self.assertEqual(status, 200)
        self.assertEqual(body["revised"], body["original"])

    def test_invalid_plan_returns_json_error(self):
        status, headers, data = self.request(
            "POST", "/api/plan",
            {"weeks": [[], [], [], [], [], []], "eventTitle": "PRIVATE"},
        )
        body = json.loads(data)
        self.assertIn(status, (400, 422))
        self.assertIsInstance(body.get("error"), str)
        self.assertNotIn("PRIVATE", data.decode("utf-8"))
        self.assertEqual(headers.get("content-type"),
                         "application/json; charset=utf-8")

    def test_invalid_score_returns_json_error(self):
        payload = read_contract("score-request")
        payload["revised"][0] = payload["revised"][1]
        status, body = self.json_request("POST", "/api/score", payload)
        self.assertIn(status, (400, 422))
        self.assertTrue(body["error"].strip())

    def test_malformed_json(self):
        status, body = self.json_request("POST", "/api/plan", "{not json",
                                         raw=True)
        self.assertEqual(status, 400)
        self.assertIn("error", body)

    def test_duplicate_json_keys_rejected(self):
        raw = ('{"weeks":[[],[],[],[]],'
               '"weeks":[["Mon 19:00"],["Mon 19:00"],'
               '["Mon 19:00"],["Mon 19:00"]]}')
        status, body = self.json_request("POST", "/api/plan", raw, raw=True)
        self.assertEqual(status, 400)
        self.assertIn("error", body)
        raw = ('{"weeks":[[],[],[]],'
               '"original":["Mon 19:00","Tue 19:00","Wed 19:00",'
               '"Thu 19:00","Fri 19:00"],"revised":'
               '["Mon 19:00","Tue 19:00","Wed 19:00","Thu 19:00",'
               '"Fri 19:00"],"revised":'
               '["Mon 19:00","Tue 19:00","Wed 19:00","Thu 19:00",'
               '"Fri 19:00"]}')
        status, body = self.json_request("POST", "/api/score", raw, raw=True)
        self.assertEqual(status, 400)
        self.assertIn("error", body)

    def test_nested_duplicate_json_keys_rejected(self):
        raw = '{"weeks":[{"Mon 19:00": true, "Mon 19:00": false}]}'
        status, body = self.json_request("POST", "/api/plan", raw, raw=True)
        self.assertEqual(status, 400)
        self.assertIn("error", body)

    def test_non_object_json(self):
        for raw in ("[]", '"text"', "42", "null", "true"):
            status, body = self.json_request("POST", "/api/plan", raw, raw=True)
            self.assertEqual(status, 400, raw)
            self.assertIn("error", body)

    def test_non_standard_json_values_rejected(self):
        raw = '{"weeks": NaN}'
        status, body = self.json_request("POST", "/api/plan", raw, raw=True)
        self.assertEqual(status, 400)
        self.assertIn("error", body)

    def test_wrong_content_type(self):
        status, headers, data = self.request(
            "POST", "/api/plan", {"weeks": [[], [], [], []]},
            content_type="text/plain",
        )
        self.assertEqual(status, 415)
        self.assertEqual(headers.get("content-type"),
                         "application/json; charset=utf-8")
        self.assertIn("error", json.loads(data))

    def test_empty_body(self):
        status, headers, data = self.request("POST", "/api/plan", b"", raw=True)
        self.assertEqual(status, 400)
        self.assertIn("error", json.loads(data))

    def test_oversized_body(self):
        raw = b'{"weeks": [' + b" " * (65536 + 10) + b"]}"
        status, headers, data = self.request("POST", "/api/plan", raw, raw=True)
        self.assertEqual(status, 413)
        self.assertIn("error", json.loads(data))

    def test_unknown_route(self):
        status, headers, data = self.request("GET", "/api/unknown")
        self.assertEqual(status, 404)
        self.assertEqual(headers.get("content-type"),
                         "application/json; charset=utf-8")
        self.assertIn("error", json.loads(data))

    def test_wrong_method(self):
        status, headers, data = self.request("GET", "/api/plan")
        self.assertEqual(status, 405)
        self.assertEqual(headers.get("allow"), "POST")
        self.assertIn("error", json.loads(data))
        status, headers, data = self.request("POST", "/api/health", {})
        self.assertEqual(status, 405)
        self.assertEqual(headers.get("allow"), "GET")

    def test_slow_client_is_closed(self):
        import socket

        original = self.httpd.request_timeout
        self.httpd.request_timeout = 0.25
        try:
            sock = socket.create_connection(("127.0.0.1", self.port), timeout=3)
            try:
                sock.sendall(
                    b"POST /api/plan HTTP/1.1\r\nHost: 127.0.0.1\r\n"
                    b"Content-Type: application/json\r\n"
                    b"Content-Length: 100\r\n\r\n{"
                )
                chunks = []
                while True:
                    try:
                        chunk = sock.recv(1024)
                    except ConnectionResetError:
                        break
                    if not chunk:
                        break
                    chunks.append(chunk)
                # The server closed (or reset) the stalled connection.
                self.assertIsInstance(b"".join(chunks), bytes)
            finally:
                sock.close()
        finally:
            self.httpd.request_timeout = original

    def test_health_has_no_identifiers(self):
        status, headers, data = self.request("GET", "/api/health")
        body = json.loads(data)
        self.assertEqual(set(body), {"ok", "mode"})
        self.assertEqual(body["mode"], "local")

    def test_queries_are_ignored_for_routing(self):
        status, body = self.json_request("GET", "/api/health?probe=1")
        self.assertEqual(status, 200)
        self.assertEqual(body["ok"], True)

    def test_non_json_route_still_json_error(self):
        status, headers, data = self.request("POST", "/api/nope", "text",
                                             content_type="text/plain",
                                             raw=True)
        self.assertEqual(status, 404)
        self.assertEqual(headers.get("content-type"),
                         "application/json; charset=utf-8")
        self.assertIn("error", json.loads(data))


if __name__ == "__main__":
    unittest.main()
