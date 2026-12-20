"""Request routing shared by the local HTTP server and Lambda proxy adapter."""
import json

from service import ApiError, health_payload, plan, score

MAX_BODY_BYTES = 65536
JSON_CONTENT_TYPE = "application/json; charset=utf-8"
_ALLOWED_CONTENT_TYPES = ("application/json",)

# path -> (allowed method, handler)
_ROUTES = {
    "/api/health": ("GET", lambda payload, mode: health_payload(mode)),
    "/api/plan": ("POST", lambda payload, mode: plan(payload)),
    "/api/score": ("POST", lambda payload, mode: score(payload)),
}


class Response:
    """A JSON HTTP response independent of the transport."""

    def __init__(self, status, payload, headers=None):
        self.status = status
        self.payload = payload
        self.headers = {"Content-Type": JSON_CONTENT_TYPE}
        if headers:
            self.headers.update(headers)


def _reject_constant(value):
    raise ValueError("Non-standard JSON value")


def _reject_duplicate_keys(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError("Duplicate JSON key")
        obj[key] = value
    return obj


def parse_json_body(raw, content_type):
    """Parse a bounded JSON request body or raise an ApiError."""
    media_type = (content_type or "").split(";", 1)[0].strip().lower()
    if media_type not in _ALLOWED_CONTENT_TYPES:
        raise ApiError(
            "Send the request with Content-Type: application/json.", status=415
        )
    if raw is None:
        raise ApiError("Request body is required.")
    if isinstance(raw, str):
        raw = raw.encode("utf-8")
    if len(raw) > MAX_BODY_BYTES:
        raise ApiError(
            f"Request body is too large. The limit is {MAX_BODY_BYTES} bytes.",
            status=413,
        )
    if not raw.strip():
        raise ApiError("Request body must be a JSON object.")
    try:
        text = raw.decode("utf-8")
        payload = json.loads(
            text,
            parse_constant=_reject_constant,
            object_pairs_hook=_reject_duplicate_keys,
        )
    except (UnicodeDecodeError, ValueError):
        raise ApiError("Request body must be valid JSON.")
    if not isinstance(payload, dict):
        raise ApiError("Request body must be a JSON object.")
    return payload


def dispatch(method, path, content_type, body, mode):
    """Route one API request and always return a JSON Response."""
    method = (method or "").upper()
    path = path or ""
    route = _ROUTES.get(path)
    if route is None:
        return Response(404, {"error": "Route not found."})
    allowed_method, handler = route
    if method != allowed_method:
        return Response(
            405,
            {"error": f"Use {allowed_method} for {path}."},
            headers={"Allow": allowed_method},
        )
    try:
        if allowed_method == "GET":
            payload = handler(None, mode)
        else:
            payload = handler(parse_json_body(body, content_type), mode)
        return Response(200, payload)
    except ApiError as error:
        return Response(error.status, {"error": error.message})
    except Exception:
        # Never log or return request content or internal details.
        return Response(500, {"error": "Internal server error."})


def encode_response(response):
    """Serialize a Response body to JSON text."""
    return json.dumps(response.payload, separators=(",", ":"))
