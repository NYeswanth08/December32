"""Tests for the Lambda proxy adapter path."""
import base64
import json
import os
import unittest
from pathlib import Path
from unittest import mock

import sys

BACKEND = Path(__file__).resolve().parents[1]
ROOT = BACKEND.parent
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

import adapter  # noqa: E402


def read_contract(name):
    return json.loads((ROOT / "contract" / f"{name}.json").read_text(encoding="utf-8"))


def v2_event(method, path, body=None, content_type="application/json",
             base64_encode=False):
    raw = None if body is None else json.dumps(body)
    if base64_encode and raw is not None:
        raw = base64.b64encode(raw.encode("utf-8")).decode("ascii")
    headers = {}
    if content_type is not None:
        headers["content-type"] = content_type
    return {
        "version": "2.0",
        "routeKey": f"{method} {path}",
        "rawPath": path,
        "rawQueryString": "",
        "headers": headers,
        "requestContext": {
            "http": {"method": method, "path": path},
            "stage": "$default",
        },
        "body": raw,
        "isBase64Encoded": base64_encode,
    }


def v1_event(method, path, body=None, content_type="application/json"):
    return {
        "httpMethod": method,
        "path": path,
        "headers": {"Content-Type": content_type} if content_type else {},
        "body": None if body is None else json.dumps(body),
        "isBase64Encoded": False,
    }


def parse(response):
    headers = {key.lower(): value for key, value in response["headers"].items()}
    return response["statusCode"], headers, json.loads(response["body"])


class AdapterTests(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch.dict(os.environ, {}, clear=False)
        patcher.start()
        self.addCleanup(patcher.stop)
        os.environ.pop("AWS_SAM_LOCAL", None)

    def test_health_lambda_mode(self):
        status, headers, body = parse(
            adapter.lambda_handler(v2_event("GET", "/api/health"), None)
        )
        self.assertEqual(status, 200)
        self.assertEqual(body, {"ok": True, "mode": "lambda"})
        self.assertEqual(headers["content-type"],
                         "application/json; charset=utf-8")
        self.assertIs(
            adapter.lambda_handler(v2_event("GET", "/api/health"))["isBase64Encoded"],
            False,
        )

    def test_health_sam_mode(self):
        os.environ["AWS_SAM_LOCAL"] = "true"
        status, headers, body = parse(
            adapter.lambda_handler(v2_event("GET", "/api/health"), None)
        )
        self.assertEqual(status, 200)
        self.assertEqual(body, {"ok": True, "mode": "sam"})

    def test_request_flag_cannot_set_mode(self):
        event = v2_event("GET", "/api/health")
        event["mode"] = "local"
        event["rawQueryString"] = "mode=local"
        status, headers, body = parse(adapter.lambda_handler(event))
        self.assertEqual(body["mode"], "lambda")

    def test_plan_v2_and_v1(self):
        payload = read_contract("plan-request")
        expected = read_contract("plan-response")
        for event in (v2_event("POST", "/api/plan", payload),
                      v1_event("POST", "/api/plan", payload)):
            status, headers, body = parse(adapter.lambda_handler(event))
            self.assertEqual(status, 200)
            self.assertEqual(body, expected)
            self.assertEqual(headers["content-type"],
                             "application/json; charset=utf-8")

    def test_base64_body(self):
        payload = read_contract("plan-request")
        event = v2_event("POST", "/api/plan", payload, base64_encode=True)
        status, headers, body = parse(adapter.lambda_handler(event))
        self.assertEqual(status, 200)
        self.assertEqual(body, read_contract("plan-response"))

    def test_invalid_base64_body(self):
        event = v2_event("POST", "/api/plan", {"weeks": []})
        event["body"] = "***not base64***"
        event["isBase64Encoded"] = True
        status, headers, body = parse(adapter.lambda_handler(event))
        self.assertEqual(status, 400)
        self.assertIn("error", body)

    def test_score_and_weekend(self):
        planned = read_contract("plan-response")
        for scenario in ("score", "weekend"):
            payload = read_contract(f"{scenario}-request")
            payload.update({key: planned[key]
                            for key in ("original", "revised")})
            status, headers, body = parse(adapter.lambda_handler(
                v2_event("POST", "/api/score", payload)
            ))
            self.assertEqual(status, 200)
            self.assertEqual(body, read_contract(f"{scenario}-response"))

    def test_stage_prefix_is_stripped(self):
        event = v2_event("GET", "/api/health")
        event["rawPath"] = "/prod/api/health"
        event["requestContext"]["stage"] = "prod"
        event["requestContext"]["http"]["path"] = "/prod/api/health"
        status, headers, body = parse(adapter.lambda_handler(event))
        self.assertEqual(status, 200)
        self.assertEqual(body, {"ok": True, "mode": "lambda"})

        event = v1_event("GET", "/prod/api/health")
        event["requestContext"] = {"stage": "prod"}
        status, headers, body = parse(adapter.lambda_handler(event))
        self.assertEqual(status, 200)
        self.assertEqual(body["ok"], True)

    def test_route_errors(self):
        status, headers, body = parse(adapter.lambda_handler(
            v2_event("GET", "/api/missing")
        ))
        self.assertEqual(status, 404)
        self.assertIn("error", body)
        status, headers, body = parse(adapter.lambda_handler(
            v2_event("GET", "/api/plan")
        ))
        self.assertEqual(status, 405)
        self.assertEqual(headers["allow"], "POST")
        self.assertIn("error", body)

    def test_response_content_type_on_errors(self):
        status, headers, body = parse(adapter.lambda_handler(
            v2_event("POST", "/api/plan", {"weeks": []})
        ))
        self.assertEqual(status, 400)
        self.assertEqual(headers["content-type"],
                         "application/json; charset=utf-8")
        self.assertIn("error", body)

    def test_wrong_content_type(self):
        status, headers, body = parse(adapter.lambda_handler(
            v2_event("POST", "/api/plan", {"weeks": [[], [], [], []]},
                     content_type="text/plain")
        ))
        self.assertEqual(status, 415)
        self.assertIn("error", body)

    def test_empty_and_malformed_body(self):
        event = v2_event("POST", "/api/plan")
        status, headers, body = parse(adapter.lambda_handler(event))
        self.assertEqual(status, 400)
        event = v2_event("POST", "/api/plan", {"weeks": []})
        event["body"] = "{broken"
        status, headers, body = parse(adapter.lambda_handler(event))
        self.assertEqual(status, 400)
        self.assertIn("error", body)

    def test_non_string_body(self):
        event = v2_event("POST", "/api/plan", {"weeks": []})
        event["body"] = {"weeks": []}
        status, headers, body = parse(adapter.lambda_handler(event))
        self.assertEqual(status, 400)
        self.assertIn("error", body)

    def test_oversized_body(self):
        event = v2_event("POST", "/api/plan", {"weeks": []})
        event["body"] = " " * (65537)
        status, headers, body = parse(adapter.lambda_handler(event))
        self.assertEqual(status, 413)
        self.assertIn("error", body)
        encoded = base64.b64encode(b" " * (65537)).decode("ascii")
        event["body"] = encoded
        event["isBase64Encoded"] = True
        status, headers, body = parse(adapter.lambda_handler(event))
        self.assertEqual(status, 413)

    def test_malformed_event(self):
        for event in (None, [], {}, {"requestContext": {}}):
            response = adapter.lambda_handler(event)
            self.assertEqual(response["statusCode"], 400)
            body = json.loads(response["body"])
            self.assertIn("error", body)

    def test_no_echo_of_submitted_data(self):
        event = v2_event("POST", "/api/plan",
                         {"weeks": [[], [], [], []], "eventTitle": "SECRET"})
        status, headers, body = parse(adapter.lambda_handler(event))
        self.assertEqual(status, 400)
        self.assertNotIn("SECRET", json.dumps(body))


if __name__ == "__main__":
    unittest.main()
