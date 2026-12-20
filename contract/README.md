# December 32 shared interface, version 1

The contract files and checks form the shared baseline. Do not change the expected results to make a test pass. Use relative browser URLs and a development proxy. The frontend should be able to reach a Python server on 127.0.0.1 port 8787, AWS SAM on port 3000, or a configured authorised API. The frontend owns the proxy.

The files plan-request.json, plan-response.json, score-request.json, score-response.json, weekend-request.json and weekend-response.json are reproducible examples. A local date like 19:00 refers to the user's chosen time zone. Calculate overlaps and resolve dates on device. Use lists of unavailable slot labels. Keep titles, identities, locations, calendar text and precise event metadata on device.

## GET /api/health

Return HTTP 200 with JSON {"ok":true,"mode":"local"} or "sam" or "lambda" for the actual runtime. Derive the mode on the server, never from a request flag. No account details. A mode label alone does not prove deployment.

## POST /api/plan

Accept JSON with only the key weeks, exactly FOUR lists, oldest first. A list has zero to fourteen unique labels matching the sample solver. Allowed weekdays are Mon to Fri with 19:00 or 20:00 starts. Sat and Sun have 10:00 or 16:00 starts. Use one plain space between day and time. Empty means all 14 are available. Reject extra fields and malformed lists.
Return the keys from plan-response.json. Use the starter's ranking rule, including deterministic ties. Derive the candidate count and scores. Save the original and revised plans on the client as an immutable comparison before asking for weeks five and six.

## POST /api/score

Accept only weeks, original and revised. Require exactly TWO lists and two valid weekly plans with five distinct days, one valid slot per day, each session lasting one hour. Do not call choose or otherwise optimise here. Evaluate the supplied plans separately on the same two lists. Include both original and revised with sessions_that_fit, sessions_planned, sessions_by_week and conflicts_by_week. This is an explanatory simulator. The frontend displays the plans it actually froze. If someone changes the original or goals, start an explicitly labelled new comparison.

## Failures, scenarios and extensions

Respond to invalid inputs with HTTP 400 or 422 and JSON {"error":"A short actionable message"}. Avoid echoing submitted data. Do not silently switch to synthetic data. Designate fixture mode conspicuously. Prevent late responses overwriting a newer run. Avoid exposing credentials in JavaScript. Never assume a cloud account or network is available.

The 5 x 60 example and the version 1 endpoints stay reproducible. For a configurable daily or weekly goal, agree on a separate versioned schema in the handoff and preserve these tests. Explicitly protect fixed days and sleep constraints. Do not silently relax a goal to find a better score. In the fully busy case, report zero fit with a visible shortfall rather than claiming the least bad plan is achievable.
