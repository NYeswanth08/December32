# December 32 backend

The backend is a deterministic Python schedule planner and scorer. It uses
only the Python standard library for local mode and needs no credentials.

## Files

- `december32.py` - original standalone starter. It still works with
  `py backend/december32.py`, and its `lambda_handler({}, None)` returns the
  synthetic six-week demo. Do not change its shape.
- `service.py` - shared validation, planning and scoring logic.
- `api.py` - request routing and JSON body checks shared by both transports.
- `server.py` - local loopback HTTP server on port 8787.
- `adapter.py` - AWS Lambda proxy adapter for API Gateway v1 and v2 events.
- `tests/` - unit and request-level tests.

`december32.lambda_handler` takes `{}` or `{"weeks": [...six weeks...]}`.
`adapter.lambda_handler` takes an API Gateway proxy event and returns a proxy
response.

## Local start (Windows and other systems)

No dependencies are needed beyond Python 3.10 or newer. Install nothing.

From the project root:

    py backend/server.py

Use `python` instead of `py` if that is the installed launcher. The server
binds only to `127.0.0.1` and listens on port 8787 by default. Stop it with
Ctrl+C. Optional flags: `--port 8787` and `--host 127.0.0.1`.

Repeatable start command:

    py backend/server.py --port 8787

## Endpoints

- `GET /api/health` returns `{"ok":true,"mode":"local"}`. The mode comes from
  the runtime. The Lambda adapter returns `"lambda"`, or `"sam"` when
  `AWS_SAM_LOCAL` is set.
- `POST /api/plan` accepts only `{"weeks": [w1, w2, w3, w4]}`. Each week is a
  list of 0 to 14 unique labels from the 14 allowed slots. The server checks
  only the four planning weeks and returns the original plan, revised plan,
  candidate count and planning evidence.
- `POST /api/score` accepts only `{"weeks": [w5, w6], "original": [...],
  "revised": [...]}`. Both plans must have five sessions on five distinct
  days, one valid slot per day. Each slot is a one-hour session. The server
  scores the two plans exactly as supplied and never searches.

Errors use HTTP 400, 404, 405, 413 or 415 with a JSON body
`{"error": "..."}`. Request bodies are not logged or echoed.

## Allowed slots and ranking

Weekday slots: Mon to Fri at 19:00 or 20:00. Weekend slots: Sat and Sun at
10:00 or 16:00. There are 21 ways to choose five days from seven, and 32 time
patterns for each choice, so the planner checks 672 plans. Every plan has
five one-hour sessions per week, or 300 minutes.

The planner uses only weeks 1 to 4. It ranks plans by total conflicts, then
the worst week, then moves from the original, then later time choices, then
the plan tuple itself for a deterministic tie-break. It always returns both
plans, even when the revised plan has no advantage. A plan with conflicts is
a comparison, not a promise that sessions will happen.

Scoring uses only the two supplied weeks and the two frozen plans. It does no
search, no tuning and no backfill. Ties are reported as equal fit. When both
plans conflict, the conflicts are returned for each week.

## Validation limits

- Body limit: 65536 bytes.
- Content type must be `application/json`.
- Duplicate JSON keys, NaN/Infinity and non-object bodies are rejected.
- Extra fields, wrong week counts, invalid labels, duplicate slots, duplicate
  days and wrong data types are rejected.
- A missing, stalled or oversized request cannot loop or hang a worker.

## Tests

From the project root:

    py -m unittest discover -s backend/tests -p "test_*.py" -v

Then start the server in another terminal and run the connected check:

    py checks/verify_demo.py --api http://127.0.0.1:8787

## Scope and limitations

- Local mode is a plain Python HTTP server, not AWS. The health label proves
  only which code path is running.
- Overlap is decided on the 14 one-hour slot labels. Partial overlaps, time
  zones and calendar parsing belong to the frontend before it sends labels.
- V1 supports only the fixed five-session weekday-evening goal with weekend
  flexibility. See `handoff/API-EXTENSION.md` for the proposed versioned
  extension.
- No credentials, database, external service or account data is used.
- The AWS SAM template and its real test status are in `infra/README.md` and
  `handoff/API-STATUS.md`.
