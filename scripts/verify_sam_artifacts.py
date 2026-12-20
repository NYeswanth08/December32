"""Verify the SAM-built PlannerFunction artifact with synthetic Lambda events.

Run from the project root after `sam build --template infra/template.yaml`:
    py scripts/verify_sam_artifacts.py

This script executes the packaged `.aws-sam/build/PlannerFunction/adapter.py`
handler directly with Python. It does not require Docker and does not prove
containerized SAM execution or AWS cloud deployment.
"""
import argparse
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_ARTIFACT = ROOT / ".aws-sam" / "build" / "PlannerFunction"
EVENTS_DIR = ROOT / "infra" / "events"
CONTRACT_DIR = ROOT / "contract"


def load_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def require(condition: bool, message: str):
    if not condition:
        raise AssertionError(message)


def parse_proxy_response(response: dict):
    require(isinstance(response, dict), "Lambda proxy response must be a dict")
    require("statusCode" in response and "body" in response, "Missing statusCode or body")
    headers = {k.lower(): v for k, v in response.get("headers", {}).items()}
    require(
        headers.get("content-type", "").startswith("application/json"),
        f"Unexpected Content-Type: {headers.get('content-type')!r}",
    )
    return response["statusCode"], json.loads(response["body"])


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--artifact",
        type=Path,
        default=DEFAULT_ARTIFACT,
        help="Path to the built PlannerFunction directory (default: .aws-sam/build/PlannerFunction)",
    )
    args = parser.parse_args(argv)
    artifact_dir = args.artifact.resolve()

    if not (artifact_dir / "adapter.py").is_file():
        sys.stderr.write(
            f"Built artifact not found at {artifact_dir}.\n"
            "Run `sam build --template infra/template.yaml` first.\n"
        )
        return 1

    # Load strictly from the SAM-built artifact directory, not backend/.
    sys.path.insert(0, str(artifact_dir))
    import adapter  # type: ignore[import-not-found]

    loaded_from = Path(adapter.__file__).resolve()
    require(
        artifact_dir in loaded_from.parents,
        f"Expected adapter from {artifact_dir}, loaded from {loaded_from}",
    )

    saved_sam_local = os.environ.get("AWS_SAM_LOCAL")
    try:
        # 1. Health check: SAM local mode vs Lambda runtime mode.
        os.environ["AWS_SAM_LOCAL"] = "true"
        status, body = parse_proxy_response(
            adapter.lambda_handler(load_json(EVENTS_DIR / "health-v2.json"), None)
        )
        require(status == 200 and body == {"ok": True, "mode": "sam"}, f"SAM health: {status} {body}")
        print("PASS health-v2.json (AWS_SAM_LOCAL=true -> mode: sam)")

        os.environ.pop("AWS_SAM_LOCAL", None)
        status, body = parse_proxy_response(
            adapter.lambda_handler(load_json(EVENTS_DIR / "health-v2.json"), None)
        )
        require(status == 200 and body == {"ok": True, "mode": "lambda"}, f"Lambda health: {status} {body}")
        print("PASS health-v2.json (unset -> mode: lambda)")

        # 2. Planning, holdout scoring, and weekend counterexample fixtures.
        os.environ["AWS_SAM_LOCAL"] = "true"
        for event_stem, contract_stem in (
            ("plan-v2", "plan-response"),
            ("score-v2", "score-response"),
            ("weekend-v2", "weekend-response"),
        ):
            status, body = parse_proxy_response(
                adapter.lambda_handler(load_json(EVENTS_DIR / f"{event_stem}.json"), None)
            )
            expected = load_json(CONTRACT_DIR / f"{contract_stem}.json")
            require(
                status == 200 and body == expected,
                f"{event_stem}.json mismatch: status={status}",
            )
            print(f"PASS {event_stem}.json -> matches contract/{contract_stem}.json")

        # 3. Changed-input recomputation (all-free weeks preserve original plan).
        changed = load_json(EVENTS_DIR / "plan-v2.json")
        changed["body"] = json.dumps({"weeks": [[], [], [], []]})
        status, body = parse_proxy_response(adapter.lambda_handler(changed, None))
        require(
            status == 200 and body["revised"] == body["original"],
            f"Changed input failed: {status} {body}",
        )
        print("PASS changed-input recomputation (all-free weeks preserve original)")

        # 4. Named API Gateway stage prefix matching infra/template.yaml default 'local'.
        staged = load_json(EVENTS_DIR / "health-v2.json")
        staged["rawPath"] = "/local/api/health"
        staged["requestContext"]["stage"] = "local"
        status, body = parse_proxy_response(adapter.lambda_handler(staged, None))
        require(
            status == 200 and body == {"ok": True, "mode": "sam"},
            f"Named stage failed: {status} {body}",
        )
        print("PASS named stage prefix (/local/api/health -> 200)")

        # 5. Ambiguous duplicate JSON object keys rejected with HTTP 400.
        dup = load_json(EVENTS_DIR / "plan-v2.json")
        dup["body"] = (
            '{"weeks":[[],[],[],[]],'
            '"weeks":[["Mon 19:00"],["Mon 19:00"],["Mon 19:00"],["Mon 19:00"]]}'
        )
        status, body = parse_proxy_response(adapter.lambda_handler(dup, None))
        require(
            status == 400 and isinstance(body.get("error"), str) and body["error"].strip(),
            f"Duplicate keys should return 400: {status} {body}",
        )
        print("PASS duplicate JSON key rejection (HTTP 400)")

        print(f"Artifact verified: {loaded_from}")
        print(
            "Scope: direct Python execution of the SAM-built artifact only. "
            "No container runtime or AWS cloud endpoint was tested."
        )
        return 0
    finally:
        if saved_sam_local is None:
            os.environ.pop("AWS_SAM_LOCAL", None)
        else:
            os.environ["AWS_SAM_LOCAL"] = saved_sam_local


if __name__ == "__main__":
    raise SystemExit(main())
