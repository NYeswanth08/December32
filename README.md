# December 32

**Will your goal fit your week?** Try your New Year's resolution against your real schedule before January 1.

December 32 is a local-first resolution rehearsal app. Before committing to a five-hour weekly habit for the new year, you rehearse it against four planning weeks, freeze one revised schedule without peeking ahead, and test both schedules on two previously unseen weeks—then flip the weekend assumption to see when the original plan wins.

---

## The New Year Problem & Intended Users

Most New Year's resolutions break structurally before motivation even matters: a student or working adult plans **"Mon–Fri 7–8 PM"** assuming every week looks calm, while recurring labs, shifts, commutes, and rest quietly remove two or more evenings every week.

December 32 is built for:
- Students, commuters, and working adults testing a recurring **5 sessions × 60 minutes (300 min/week)** commitment before January 1.
- Anyone who wants to check real calendar availability **locally in browser memory** without uploading private event titles, locations, or identities.

> **Important limit:** December 32 measures **calendar fit only**. An open time slot does not guarantee completion, focus, motivation, or habit success.

---

## Screenshots

| Landing (`1366×900`) | Unseen Holdout Reveal (`1366×900`) | Mobile (`360×800`) |
| --- | --- | --- |
| ![December 32 landing page](docs/screenshots/landing-desktop.png) | ![December 32 holdout reveal comparing Original 5/10 vs Revised 9/10](docs/screenshots/reveal-desktop.png) | ![December 32 mobile landing view](docs/screenshots/landing-mobile.png) |

*(Synthetic fictional student example shown above. No real user calendars or personal data appear in any screenshot.)*

---

## Two Guided Journeys

1. **Landing page:** Animated tear-off **December 32** desk calendar (with pause-motion and reduced-motion support), `"Try the student demo"` and `"Use my schedule"` buttons, `"How it works"`, and an `"Under the hood"` architecture & sanitized evidence panel.
2. **Student demo (`StudentJourney`):**
   - **Your goal:** Fictional student studying cybersecurity Mon–Fri at 7:00 PM (5 hours / 300 min per week).
   - **The reality:** Sends **only Weeks 1–4** to `POST /api/plan` and reveals where busy time collides (`12 of 20` planned sessions fit).
   - **The better time:** Shows the deterministic revision (`20 of 20` fit in Weeks 1–4 by moving `Tue 19:00` and `Thu 19:00` to `Sat 10:00` and `Sun 10:00`, keeping **300 min/week**).
   - **The big reveal:** Unseals Weeks 5–6 and calls `POST /api/score` with both frozen plans (**5/10** Original vs. **9/10** Revised, with per-week missing minutes and clickable missed-session details).
   - **What if weekends become busy?** Evaluates `contract/weekend-request.json` separately while keeping the initial holdout on screen (**10/10** Original vs. **6/10** Revised).
   - **Save your schedule:** Previews and downloads a 30-event RFC 5545 `.ics` file for either plan. Never writes directly to any calendar.
3. **Your own schedule (`PersonalJourney`):**
   - Pick a goal (or describe `"Something else"` — daily phrasing triggers an explicit non-conversion warning).
   - Edit availability **one week at a time** (Weeks 1–6) with Undo, Clear week, Copy to all weeks, explicit free-time confirmation, start Monday / time-zone selector (including `UTC`), and local `.ics` import parsed in browser memory via `ical.js`.
   - Review plain-language summary, inspect the exact anonymous 4-week JSON payload, and tick explicit consent before sending.
   - View rehearsed Weeks 1–4, unapproved-weekend warnings, zero-fit honesty, unseen Weeks 5–6 holdout test, weekend reversal, and `.ics` download.

### Why 672 Plans Exist

Each weekly schedule selects **5 distinct days out of 7** and **1 of 2 allowed 1-hour starts per day** (`Mon–Fri`: `19:00` or `20:00`; `Sat–Sun`: `10:00` or `16:00`):

$$\binom{7}{5} \times 2^5 = 21 \times 32 = 672$$

Every candidate is ranked deterministically by:
1. Fewest total conflicts across Weeks 1–4.
2. Fewest conflicts in the single worst planning week (max misses in one week).
3. Fewest moves away from the original baseline (`Mon–Fri 19:00`).
4. Fewest secondary/later starts (`20:00` weekday / `16:00` weekend).
5. Deterministic lexicographical order on the sorted 5-slot tuple.

---

## Architecture

```mermaid
flowchart LR
    ICS["Local .ics file (on device)"] --> UI["React + TypeScript + Vite<br/>(frontend/, port 5173)<br/>ical.js parser & exporter"]
    UI -->|"Relative /api proxy<br/>(anonymous slot labels only)"| API["Local Python Server<br/>(backend/server.py, port 8787)<br/>or AWS Lambda Proxy Adapter"]
    API --> SVC["Shared Contract Service<br/>(backend/service.py & api.py)"]
    SVC --> ENG["Deterministic Engine<br/>(backend/december32.py)<br/>672 plans, 300 min/week"]
```

- **Frontend (`frontend/`):** React 18, TypeScript, Vite, `ical.js`, `lucide-react`, self-hosted `Manrope` and `Instrument Serif` fonts (`frontend/public/fonts/`). Lockfile stays inside `frontend/`.
- **Backend (`backend/`):** Python 3 standard library (`server.py`, `api.py`, `service.py`, `adapter.py`, `december32.py`). Zero external Python dependencies. See [backend/README.md](backend/README.md).
- **AWS Template (`infra/`):** AWS SAM template (`infra/template.yaml`) and synthetic API Gateway v2 invoke events (`infra/events/*.json`). See [infra/README.md](infra/README.md).
- **Shared Contract (`contract/` & `checks/`):** Unmodified v1 baseline and verification script.
- **Browser Tests (`browser-tests/`):** Playwright end-to-end suite covering `1366×900`, `768×1024`, and `360×800`.
- **Synthetic Fixtures (`test-data/`):** Fictional `.ics` files for local import and edge-case testing.
- **Reproducible Verification Scripts (`scripts/`):** `scripts/verify_sam_artifacts.py` tests the SAM-built `.aws-sam/build/PlannerFunction` artifact directly against synthetic API Gateway v2 event fixtures.

---

## Windows Run Commands

### 1. Baseline & Backend Tests

Run from `December32/` (substitute `python` if `py` is not your launcher):

```powershell
py checks/verify_demo.py
py -m unittest discover -s backend/tests -p "test_*.py" -v
```

### 2. Start the Local Python API (Terminal 1)

```powershell
py backend/server.py --port 8787
```

Verify the live API from another terminal:

```powershell
py checks/verify_demo.py --api http://127.0.0.1:8787
```

### 3. Start the Frontend (Terminal 2)

```powershell
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api/*` to `http://127.0.0.1:8787` by default. To target another local runtime (such as AWS SAM local on port `3000`), copy `frontend/.env.example` to `frontend/.env` and set `VITE_API_PROXY_TARGET`.

> **Preview mode:** If `/api/health` is unreachable, an offline banner lets you explicitly open preview mode for the bundled student sample only. Custom schedules remain disabled, and live API errors never silently substitute fixtures.

---

## Reproducible Tests

### Frontend unit & component tests (from `frontend/`)

```powershell
npm run typecheck
npm test
npm run build
```

### Browser end-to-end tests (from `browser-tests/`)

With the backend running on `127.0.0.1:8787` and the frontend on `127.0.0.1:5173` (or set `$env:DEC32_BASE_URL="http://127.0.0.1:4173"` for `vite preview`):

```powershell
$env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD="1"
npm install
npm test
```

### Reproducible AWS SAM artifact verification (from project root)

After `sam build --template infra/template.yaml`:

```powershell
py scripts/verify_sam_artifacts.py
```

Latest verified results:
- `checks/verify_demo.py` (offline & live `127.0.0.1:8787`): **PASS**
- `backend/tests/` (`unittest`): **60/60 PASS**
- `scripts/verify_sam_artifacts.py` (direct Python execution of `.aws-sam/build/PlannerFunction/adapter.py`): **8/8 PASS**
- `frontend`: `typecheck` **PASS**, Vitest **6/6 files, 39/39 tests PASS**, `vite build` **PASS**
- `browser-tests`: Playwright across `1366×900`, `768×1024`, `360×800` against `dist/` preview + live local API: **21/21 PASS**

---

## AWS Status & Local vs. Cloud Separation

- **Local Python runtime (`backend/server.py`):** Implemented and verified live (`mode: "local"`).
- **AWS Lambda proxy adapter (`backend/adapter.py`):** Implemented and unit-tested locally for API Gateway v1/v2 events, base64 bodies, and named stage-prefix stripping (`/local/api/health` and `/prod/api/health` → `200`).
- **AWS SAM open-source CLI (`1.175.0`) + template (`infra/template.yaml`):**
  - `sam --version` → **PASS** (`SAM CLI, version 1.175.0`)
  - `sam validate --template infra/template.yaml --lint` → **PASS** (`cfn-lint 1.58.0`)
  - `sam build --template infra/template.yaml` → **PASS** (`Build Succeeded`, built artifacts in `.aws-sam/build/PlannerFunction/`)
  - `py scripts/verify_sam_artifacts.py` (direct Python execution of the SAM-built `.aws-sam/build/PlannerFunction/adapter.py` artifact against `infra/events/{health,plan,score,weekend}-v2.json`, plus changed-input, named-stage `/local/api/health`, and duplicate-key checks) → **PASS**
- **AWS SAM container execution (`sam local invoke` / `sam local start-api`):** **Blocked on this machine** — no Docker/Podman container runtime is installed (`Error: Running AWS SAM projects locally requires a container runtime`).
- **AWS Lambda / API Gateway cloud deployment:** **Not executed.** No paid cloud resources were created.
- **Amazon Bedrock / Amplify / DynamoDB / Cognito:** **Not used** by this v1 build. Manual controls work without any AI model.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [infra/README.md](infra/README.md) for setup and cleanup steps.

---

## Privacy Limits

- Imported `.ics` files, event titles, descriptions, locations, and goal notes stay strictly in browser memory. Nothing is written to `localStorage`, analytics, crash logs, or server logs.
- `POST /api/plan` sends **only** `{"weeks": [4 lists]}` of anonymous slot labels.
- `POST /api/score` sends **only** `{"weeks": [2 lists], "original": [...], "revised": [...]}`.
- Backend requests reject duplicate JSON keys, extra fields, non-standard JSON (`NaN`/`Infinity`), wrong content types, and oversized bodies (>65536 bytes).

---

## Cleanup

Stop local processes with `Ctrl+C` in each terminal. To remove local generated outputs:

```powershell
Remove-Item -Recurse -Force frontend/dist, frontend/node_modules, browser-tests/node_modules, browser-tests/test-results, .aws-sam -ErrorAction SilentlyContinue
```

Remove `frontend/.env` if created locally. No AWS cloud resources were created by this project.

---

## Third-Party Attribution & Licences

- **React / React DOM** — MIT License
- **Vite** — MIT License
- **TypeScript** — Apache-2.0 License
- **ical.js** (`^2.2.1`) — Mozilla Public License 2.0 (MPL-2.0) — local RFC 5545 parsing and export
- **lucide-react** — ISC License
- **Manrope** & **Instrument Serif** (self-hosted WOFF2 in `frontend/public/fonts/`) — SIL Open Font License (OFL)
- **Vitest / Testing Library / jsdom / Playwright** — MIT / Apache-2.0 Licenses (development and testing only)

Built on the supplied December 32 concept, `contract/`, `checks/`, and `backend/december32.py` starter baseline. Keep private submission documents and AI-tool contribution disclosures in the separate event write-up outside this repository.
