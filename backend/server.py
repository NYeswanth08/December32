"""Local HTTP API for December 32.

Run from the project root with: py backend/server.py
The server binds to the loopback address only and uses only the Python
standard library. It calls the same service functions as the Lambda adapter.
"""
import argparse
import os
import signal
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from api import MAX_BODY_BYTES, dispatch, encode_response

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8787
LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}


class ApiHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "December32API/1.0"
    sys_version = ""
    timeout = 10

    def setup(self):
        super().setup()
        self.connection.settimeout(getattr(self.server, "request_timeout", 10))

    def _handle(self):
        path = urlsplit(self.path).path
        body = None
        length_header = self.headers.get("Content-Length")
        if length_header is not None:
            try:
                length = int(length_header)
            except ValueError:
                length = -1
            if length < 0:
                self._send_json(400, {"error": "Invalid Content-Length header."})
                self.close_connection = True
                return
            if length > MAX_BODY_BYTES:
                self._send_json(
                    413,
                    {
                        "error": "Request body is too large. "
                        f"The limit is {MAX_BODY_BYTES} bytes."
                    },
                )
                self.close_connection = True
                return
            try:
                body = self.rfile.read(length) if length else b""
            except (TimeoutError, ConnectionError):
                # A stalled client must not pin a worker thread.
                self.close_connection = True
                return
        self._send(
            dispatch(
                self.command,
                path,
                self.headers.get("Content-Type"),
                body,
                self.server.mode,
            )
        )

    def _send(self, response):
        body = encode_response(response).encode("utf-8")
        self.send_response(response.status)
        for name, value in response.headers.items():
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _send_json(self, status, payload):
        import json

        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    do_GET = _handle
    do_POST = _handle
    do_PUT = _handle
    do_DELETE = _handle
    do_PATCH = _handle
    do_HEAD = _handle

    def log_message(self, format, *args):
        # Log only method, path and status. Never log request bodies.
        sys.stderr.write("%s - %s\n" % (self.address_string(), format % args))


class ApiServer(ThreadingHTTPServer):
    daemon_threads = True
    # On Windows SO_REUSEADDR lets two servers bind the same port, so only
    # reuse the address on POSIX systems.
    allow_reuse_address = os.name != "nt"
    request_timeout = 10

    def __init__(self, address, mode="local", request_timeout=10):
        super().__init__(address, ApiHandler)
        self.mode = mode
        self.request_timeout = request_timeout


def make_server(host=DEFAULT_HOST, port=DEFAULT_PORT, mode="local"):
    if host not in LOOPBACK_HOSTS:
        raise ValueError("Bind the local API to a loopback address only.")
    return ApiServer((host, port), mode=mode)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default=DEFAULT_HOST, choices=sorted(LOOPBACK_HOSTS))
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    args = parser.parse_args(argv)
    try:
        server = make_server(args.host, args.port)
    except (OSError, ValueError) as error:
        sys.stderr.write(f"Could not start the API on {args.host}:{args.port}: {error}\n")
        return 1
    sys.stderr.write(
        f"December 32 local API listening on http://{args.host}:{args.port} "
        "(mode: local)\nPress Ctrl+C to stop.\n"
    )
    sys.stderr.flush()

    def stop(signum, frame):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, stop)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
