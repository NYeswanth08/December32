# December 32 AWS infrastructure

This folder holds an AWS SAM template for the Lambda proxy adapter and an HTTP
API. The template uses no database, secrets, external services or extra AWS
resources. The Lambda function has no AWS permission policies because it only
runs Python code.

## Prerequisites for Windows

1. Python 3.10 or newer (`py --version`).
2. AWS SAM CLI and its prerequisites (`sam --version`).
3. A working container runtime for `sam local` commands.
4. AWS credentials only when you choose to deploy. Local SAM runs need no
   account access.

Check prerequisites before starting:

    sam --version
    docker --version
    py --version

If SAM or the container runtime is missing, stop here and report it. Do not
label the Python-only path as AWS.

## Template contents

- `template.yaml` - Lambda function `PlannerFunction` with code from
  `../backend/`, handler `adapter.lambda_handler`, runtime `python3.12`.
  It exposes `GET /api/health`, `POST /api/plan` and `POST /api/score` on an
  HTTP API. Stage throttling limits requests. AWS IAM authorization
  (`AWS_IAM`) is the default for the API so a deployed stage is not a public
  write endpoint.
- `events/*.json` - synthetic proxy fixtures for `sam local invoke`.

## Validate and build

From the project root:

    sam validate --template infra/template.yaml --lint
    sam build --template infra/template.yaml

`sam build` reads `CodeUri: ../backend/`, packages `service.py`, `api.py`,
`adapter.py` and `december32.py`, and puts the build output under the current
working directory (`.aws-sam/`, ignored by Git).

## Invoke the function locally

From the project root:

    sam local invoke PlannerFunction ^
      --template infra/template.yaml ^
      --event infra/events/health-v2.json
    sam local invoke PlannerFunction ^
      --template infra/template.yaml ^
      --event infra/events/plan-v2.json
    sam local invoke PlannerFunction ^
      --template infra/template.yaml ^
      --event infra/events/score-v2.json
    sam local invoke PlannerFunction ^
      --template infra/template.yaml ^
      --event infra/events/weekend-v2.json

On Git Bash or other POSIX shells, use `\` line continuations or one line.

The health event returns `"mode":"sam"` when SAM sets `AWS_SAM_LOCAL=true`.

## Start the local HTTP API

From the project root:

    sam local start-api --template infra/template.yaml --port 3000

Then, from another terminal:

    py checks/verify_demo.py --api http://127.0.0.1:3000

If the local emulator rejects requests because of the IAM authorizer, keep
the tracked template protected and use a temporary copy without the `Auth`
block for local testing only. Do not commit that copy. Record what actually
happened.

## Deploy (optional and requires explicit approval)

Do not deploy without the user's approval. The template expects `sam build`
first. Example for a guided managed deployment:

    sam deploy --guided --template-file infra/template.yaml

A deployed stage requires AWS IAM (SigV4) signed requests. The browser demo
uses the local proxy and has no AWS credentials. Do not put keys in browser
code or in the repository.

## Cleanup

For a deployed stack created with a known stack name:

    aws cloudformation delete-stack --stack-name <stack-name>
    aws cloudformation wait stack-delete-complete --stack-name <stack-name>

Remove local build output:

    rm -rf .aws-sam

Also remove any local SAM container images if your runtime keeps them.

## Cost notes

- Local SAM and plain Python runs cost nothing in AWS.
- A deployed Lambda function on short, low-traffic requests normally fits in
  the AWS free tier, but pricing changes and this project gives no guarantee.
  API Gateway request charges may apply. Check the current AWS pricing page
  before deploying.
- Throttling limits reduce accidental load but do not replace authorization.

## Honest status

This machine has no `sam` CLI and no container runtime on PATH at build time,
so the template and fixtures were checked by direct Python calls to the
adapter, not by a real SAM run. See `handoff/API-STATUS.md` for the exact
commands and results.
