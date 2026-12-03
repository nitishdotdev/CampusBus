# CampusBus implementation status

Foundation merged on 2026-12-03 in PR #19. The production observations dated 2026-12-02 below refer to the previous baseline, `d6b36f9`.

This file is the implementation ledger. Update it in every PR that changes status. It supersedes the earlier CampusMove/MongoDB status table, which is removed.

## Canonical architecture

- Backend: `apps/api` (Express, Socket.IO), PostgreSQL. Do not add MongoDB.
- Frontend: React 19, Vite, Leaflet, Tailwind CSS 3, React Router 7.
- Legacy `server/`, `server.ts` and root-level schema files are deprecated and not deployed. See `CONTEXT.md`.
- Canonical names and state values live in `CONTEXT.md`.

## Merged work

| PR | Commit on main | Scope |
|---|---|---|
| #14 | `87f585a` | Opt-in first-admin provisioning at startup |
| #15 | `9da9b25` | GPS synchronization, accuracy handling, live map, stop progression |
| #16 | `bdc2516` | Telemetry synchronization and emergency alert reliability |
| #17 | `f5a3c7b` | Trip and tracking operational states |
| #18 | `d6b36f9` | CampusBus portal entry points and role workspaces |
| #19 | `7871f929` | Foundation recovery, startup and QA coverage, access scoping, performance and accessibility fixes |
| #20 | `86abc50e` | Public landing, role selection and sign-in redesign |

## Verified on 2026-12-02

| Check | Result | Evidence |
|---|---|---|
| Type-check (`npm run lint`) | PASS | Frontend and `apps/api` |
| Frontend build | PASS | `VITE_API_V1_URL=https://campusmove-api.example.com npm run build` |
| API build | PASS | `npm run api:build` |
| Full test suite | PASS, 531 of 531, 0 skipped, 63 files (473 baseline plus startup, deadline, secret, recovery, dispatch-scope and label tests) | PostgreSQL 16 plus verified TLS, CI-equivalent setup |
| Full test suite on PostgreSQL 18 | PASS, 531 of 531, TLS | Local PostgreSQL 18.7 (embedded binaries). CI matrix added for 16 and 18 |
| Clean install from lockfile | PASS | `npm ci` on the recovered branch |
| API health endpoints (local, built bundle, TLS database) | `/healthz` 200; `/readyz` 503 `NO_CAMPUS_PROVISIONED` on an empty database | Expected. `/healthz` is the Render health check |
| Browser before-state (Chromium 158, public routes, 390 and 1280 px) | No horizontal overflow; no console errors on landing and roles | Screenshots in `qa/before/`. Chrome 109 itself was not run |
| Production frontend deployment | READY at `d6b36f9` | Vercel project `campus-bus`, production target |
| Production API deployment | Succeeded at `d6b36f9` (2026-11-28 08:35 UTC) | Render service `CampusBus`, auto-deploy on `main` |
| Production database schema | `v1` tables present | Neon project `CampusBus` (PostgreSQL 18) |
| Production data (read-only counts) | 1 campus, 4 users, 1 bus, 1 route, 1 trip | Neon, single branch and endpoint. Readiness query passes against this endpoint |
| Production restarts | Two instance restarts on 2026-12-02 (11:37 and 15:01 UTC). The 15:01 restart logged `startup failed: Connection terminated due to connection timeout` | Root cause: one-attempt schema step against a 1-second pool connect timeout. Retry added (see below) |

The sandbox cannot reach the production hostnames directly. HTTP checks of `/healthz` and `/readyz` against production are therefore NOT TESTED.

## Authenticated QA (local, isolated)

- Environment: `scripts/qa/env-up.sh` (idempotent; production mode; HTTPS through local proxies; database `campusmove_qa`).
- Seed: `scripts/qa/seed.mjs` (HTTP API only; idempotent; 2 drivers, 2 students, 2 routes, 3 buses, 3 schedules, 2 announcements, completed and active trips).
- Capture: `scripts/qa/capture.mjs` signs in through the real form for admin, student and driver at 390, 768 and 1280 px. Last run: 9 of 9 sign-ins, 0 redirects, 0 real request failures.
- Sandbox limitation: OpenStreetMap tiles are blocked (no internet). The map shows its unavailable state. Not an app defect.

### Defects found and status

| Finding | Cause | Status |
|---|---|---|
| Admin "routes live" always 0 | Route payload has no `status`; count filtered on it | Fixed: derived from buses with active trips |
| Driver status pill wrapped to two lines | Missing `whitespace-nowrap` | Fixed |
| Driver start-trip helper text ran to three lines | Copy too long | Fixed: one sentence |
| Live bus shows GPS Unavailable after seeding | Seed sent past or implausibly fast fixes. The server correctly rejected them (`IMPLAUSIBLE_JUMP`) | Fixed in seed (realistic motion, continues from last position) |
| Admin API requests "failed" in capture | Harness navigated away during polling (`ERR_ABORTED`) | Fixed in harness; not an app defect |
| Driver map legend and zoom control overlap on 390 px | Zoom sat bottom-right under Recenter | Fixed: zoom top-right; tile notice moved into the legend |
| Offline bus label below 4.5:1 contrast | Offline rule dimmed the whole marker | Fixed: only the vehicle icon is dimmed |
| Muted italic text 2.56:1 on admin buses | text-slate-400 | Fixed: text-slate-500 (4.76:1) |
| Admin desktop sign-in timeout (one run) | Not reproduced in five probes | Closed as transient; watch in future runs |

### Accessibility (automated)

- `scripts/qa/axe-scan.mjs`: axe-core, WCAG 2.0 A/AA, 2.1 AA and 2.2 AA rules, on 38 page-and-width combinations (public, admin, student, driver; 390 px and 1280 px).
- Before the fixes: 3 colour-contrast and 6 target-size violations.
- After the fixes: 0 violations.
- Keyboard (scripted Tab walk, login page, 390 px): 10 controls in logical order, each with a visible outline. Links and some buttons use a 1 px outline. Consider 2 px to clear the 3:1 focus-indicator guidance. Focus wraps to body after the last link.
- NOT covered by automation, still needs manual testing: keyboard-only journeys, focus order inside dialogs, screen-reader announcements of live GPS state, and reduced-motion behaviour on device.

## Performance (measured)

| Measure | Before | After | Method |
|---|---|---|---|
| Entry JS chunk, raw | 309 KB | 124 KB | `vite build`, `dist/assets/index-*.js` |
| Entry JS chunk, gzip | 74 KB | 36 KB | gzip -c of the same file (about 51% less) |
| Admin idle API requests, 30 s | 12 | 11 | probe on the QA stack, one window |
| Driver idle API requests, 30 s | 12 | 9 | probe, one window; `/trips` 4 to 2 |
| Student idle API requests, 30 s | 9 | 9 | probe, one window |

The polling figures come from one 30-second window each, so they are indicative only. Route pages are now lazy-loaded (22 of 23, landing page eager). Vendor chunks are unchanged. Not measured: render cost of the live map, socket connection counts, database query plans.

## Security review (targeted)

- Constant-time comparison for the bootstrap secret (fixed, tested).
- Unauthenticated routes reviewed: health, campus list, login, refresh, logout, register, password reset. All intentional.
- Dispatch phone: fixed. The anonymous campus list omits it. Members get their own campus phone from `GET /api/v1/campuses/current` (authenticated). Tested on PostgreSQL.
- Cross-campus isolation already has tests in several integration files.

## Release status

- [Foundation PR #19](https://github.com/nitishdotdev/CampusBus/pull/19) merged all 23 archive commits and two follow-up corrections. The PostgreSQL 16 and 18 jobs both passed with TLS, with 531 tests per version. The QA seed now checks that the server accepted the recorded positions.
- Public pages: redesigned landing, role picker and login. Chromium checks covered 360, 390, 768 and 1280 px. All 24 public page and width combinations passed the axe checks and had no horizontal overflow. The sign-in form had nine visible keyboard focus stops, and student, driver and admin sign-ins passed against the isolated QA API.
- Role dashboards: live shuttles and bus selection appear first for students. Drivers see their trip action and next stop prominently. The admin dashboard shows emergency actions, fleet counts and a direct path to vehicle management. All 12 role and viewport combinations passed axe and overflow checks. The isolated browser verified route filtering, trip completion and restart, keyboard dismissal of driver dialogs, and fleet navigation.
- Manual screen-reader testing, physical-device GPS acceptance and live network recovery remain open.

## Startup reliability

- `applyV1Schema` runs through `withStartupRetry`: 5 attempts, 1s base, doubling, 8s cap, 30s total deadline, 20% jitter.
- Only transient errors are retried: node network codes, SQLSTATE class 08, 57P01/57P03, 53300, and pg pool timeout messages. Auth (28xxx), catalog (3D000) and schema (42xxx) errors fail on the first attempt. Unknown errors are permanent.
- Logs redact connection strings and password assignments.
- The schema is idempotent: every DDL uses IF NOT EXISTS, and it runs in one transaction under an advisory lock.
- Integration tests (`apps/api/tests/startup-recovery.integration.test.ts`) cover outage, mid-window recovery through a TCP forwarder, bounded unavailability, invalid role, permanent SQL error, idempotent re-run, and health and readiness after recovery.
- The pool `connectionTimeoutMillis` (1000 ms) is unchanged. It governs live request latency and was not altered.
- Production: no restart or error log since 15:05 UTC on 2026-12-02 (Render logs, read-only). Recovery has not been observed in production, and it was not induced.

## Correction to earlier status

- `AdminDirectory` is wired to the v1 admin and user APIs. It is no longer "not started".
- `AdminSchedules` is wired to `schedulesV1`. It is no longer "not started".

## Known gaps and drift

| Item | Status | Action |
|---|---|---|
| Physical multi-device GPS acceptance (brief section 31) | NOT TESTED | Requires a driver phone, a student device and an admin device. Do not mark PASS without it. |
| Render health check path | Dashboard value is empty. `render.yaml` and `docs/DEPLOYMENT.md` specify `/healthz`. The Render connector has no action that sets it. | Set `/healthz` in the Render dashboard for `CampusBus`, then verify production. Not a code change. |
| Render service name | Live service is `CampusBus` (`srv-danrh2o473hc73af7020`). `render.yaml` says `campusmove-api`. | Documented in `render.yaml` and `PRODUCTION_BOOTSTRAP.md`. Not renamed, to avoid a duplicate service on Blueprint sync. |
| Database version | GitHub CI passed PostgreSQL 16 and 18. Neon production runs 18. | Keep both versions in the matrix. |
| Legacy `public` schema tables in Neon | Present alongside `v1`. | Keep until a verified migration and backup exist. Do not drop. |
| Vercel custom domain | `campus-bus-delta.vercel.app` is the documented URL. Not verified from the sandbox. | Confirm the alias in the Vercel dashboard. |
| Design system | Current palette retained: indigo/slate, Plus Jakarta Sans. | See `docs/DESIGN_SYSTEM.md`. |
| Physical-device GPS, background tracking limits | Browser tracking stops when the page is suspended. | Document in the driver runbook. Do not claim background tracking. |

## Next PRs

1. Review the Render health-check configuration and legacy database cleanup plan.
2. Run physical-device GPS acceptance with a driver phone and separate student and admin devices.
