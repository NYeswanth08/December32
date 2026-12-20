# December 32 — Architecture & Contract Notes

## Data Flow & Privacy Boundary

```text
Browser (in-memory only)                          Backend (stateless JSON API)
────────────────────────                          ────────────────────────────
• Landing, StudentJourney, PersonalJourney
• Resolution note (never sent)
• Raw .ics file + titles/locations (discarded)
• Anonymized UTC/floating/all-day spans
• 6 weeks × 14 slot flags
  ├─ Weeks 1–4 ────── POST /api/plan ───────────► Validate 4 lists, run choose()
  │                   {"weeks": [w1,w2,w3,w4]}    across 672 plans (300 min/wk)
  │ ◄──────────────── Frozen JSON response ────── Return original, revised, W1–4 scores
  │
  └─ Weeks 5–6 ────── POST /api/score ──────────► Validate 2 lists + 2 frozen plans
                      {"weeks":[w5,w6],           Evaluate only (no choose() call)
                       "original":[...],
                       "revised":[...]}
    ◄──────────────── Evaluation JSON ─────────── Return fits & conflicts by week
```

## Client-Side Guarantees (`frontend/src/hooks/useExperiment.ts` & `src/lib/`)

1. **No stale overwrites:** Every request uses both an `AbortController` and a monotonic sequence counter; abandoned or cancelled responses cannot overwrite current state.
2. **No fake success:** Live `/api/plan` or `/api/score` failures display actionable errors (`ErrorNotice.tsx`) with retry controls while preserving local inputs. Example contract JSON is allowed strictly in explicit Preview mode for the exact sample student weeks.
3. **Recalculated scores:** `deriveScoreSummary()` computes fits, misses, and per-week missing minutes directly from `conflicts_by_week`; `validatePlanResponse()` and `validateScoreResponse()` reject inconsistent totals.
4. **Calendar edge cases (`src/lib/ics.ts` & `src/lib/timezone.ts`):**
   - Adjacent endpoint meeting (`eventEnd === slotStart` or `eventStart === slotEnd`) does **not** collide (`max(s1, s2) < min(e1, e2)`).
   - Handles UTC (`Z`), floating wall-clock times, embedded `VTIMEZONE`, IANA `TZID` via `Intl.DateTimeFormat`, DST-safe conversion, `RRULE` (including finite `COUNT=` where `ical.js` returns `undefined`), `EXDATE`, `RECURRENCE-ID` overrides, `STATUS:CANCELLED`, `TRANSP:TRANSPARENT`, and all-day `VALUE=DATE` blocks.
   - Always includes `'UTC'` in `getSupportedTimeZones()` even when Chrome's `Intl.supportedValuesOf('timeZone')` omits it.
   - Unknown `TZID`, missing `DTEND`/`DURATION`, invalid `RRULE`, malformed timestamps, and safety-cap truncations require explicit acknowledgment before computing.
   - Exported `.ics` files emit 30 UTC-timestamped one-hour `VEVENT`s via `ical.js`.
5. **Accessible motion:** `DeskCalendar` and `SceneBackground` respect both `prefers-reduced-motion` and the header pause toggle, immediately revealing December 32 when motion is paused.

## Backend Security & Hardening (`backend/`)

- Rejects duplicate JSON object keys (top-level and nested), non-standard JSON constants (`NaN`/`Infinity`), extra keys, invalid slots/dates, duplicate slots/days, wrong content types (415), and oversized bodies (413, >65536 bytes).
- Strips API Gateway named stage prefixes (e.g. `/prod/api/health` → `/api/health`) inside `backend/adapter.py`.
- Enforces a 10-second socket read timeout and disables Windows `SO_REUSEADDR` in `backend/server.py`.

## Known v1 Limits

- The v1 `/api/plan` contract accepts only `{"weeks": [4 lists]}` and ranks against the fixed `Mon–Fri 19:00` baseline (5 × 60 = 300 min/week). Any custom-frequency or custom-baseline extension requires a separate versioned v2 schema.
- AWS SAM CLI `1.175.0` passed `sam validate --lint`, `sam build`, and direct Python verification of the built `.aws-sam/build/PlannerFunction` artifact. Containerized `sam local invoke` / `sam local start-api` require Docker/Podman (not installed on this machine), and no cloud Lambda deployment has been performed.
