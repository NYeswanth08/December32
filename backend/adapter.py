"""AWS Lambda proxy adapter for December 32.

Supports API Gateway REST (v1) and HTTP API (v2) proxy events. The runtime
mode is derived from the environment, never from a request field.
"""
import base64
import binascii
import json
import os

from api import MAX_BODY_BYTES, dispatch, encode_response


def runtime_mode():
    """Return 'sam' for a local SAM run, otherwise 'lambda'."""
    if os.environ.get("AWS_SAM_LOCAL", "").strip().lower() in ("1", "true", "yes"):
        return "sam"
    return "lambda"


def _request_parts(event):
    if not isinstance(event, dict):
        return None
    method = None
    path = None
    request_context = event.get("requestContext")
    if isinstance(request_context, dict):
        http = request_context.get("http")
        if isinstance(http, dict):
            method = http.get("method")
        if method is None:
            method = request_context.get("httpMethod")
    if method is None:
        method = event.get("httpMethod")
    path = event.get("rawPath") or event.get("path")
    if not isinstance(method, str) or not isinstance(path, str):
        return None
    stage = request_context.get("stage") if isinstance(request_context, dict) else None
    if isinstance(stage, str) and stage and stage != "$default":
        prefix = f"/{stage}"
        if path == prefix:
            path = "/"
        elif path.startswith(prefix + "/"):
            path = path[len(prefix):]
    return method, path


def _header(event, name):
    headers = event.get("headers")
    if not isinstance(headers, dict):
        return None
    target = name.lower()
    for key, value in headers.items():
        if isinstance(key, str) and key.lower() == target:
            return value if isinstance(value, str) else None
    return None


def lambda_handler(event, context=None):
    """Handle an API Gateway proxy event and return a proxy response."""
    parts = _request_parts(event)
    if parts is None:
        return _proxy_error(400, "Request format is invalid.")
    method, path = parts
    content_type = _header(event, "Content-Type")
    raw_body = event.get("body")
    if event.get("isBase64Encoded"):
        if not isinstance(raw_body, str):
            return _proxy(dispatch(method, path, content_type, None, runtime_mode()))
        if len(raw_body) > MAX_BODY_BYTES * 2:
            return _proxy_error(
                413,
                f"Request body is too large. The limit is {MAX_BODY_BYTES} bytes.",
            )
        try:
            raw_body = base64.b64decode(raw_body, validate=True)
        except (binascii.Error, ValueError):
            return _proxy_error(400, "Request body is not valid base64.")
    elif raw_body is not None and not isinstance(raw_body, str):
        return _proxy_error(400, "Request body must be text.")
    response = dispatch(method, path, content_type, raw_body, runtime_mode())
    return _proxy(response)


def _proxy(response):
    return {
        "statusCode": response.status,
        "headers": dict(response.headers),
        "body": encode_response(response),
        "isBase64Encoded": False,
    }


def _proxy_error(status, message):
    body = json.dumps({"error": message}, separators=(",", ":"))
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json; charset=utf-8"},
        "body": body,
        "isBase64Encoded": False,
    }
