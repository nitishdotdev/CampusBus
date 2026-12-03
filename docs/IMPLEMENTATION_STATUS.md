# CampusBus implementation status

Last verified: 2026-12-02 against `main` at `d6b36f9` (merge of PR #18).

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

## Verified on 2026-12-02

| Check | Result | Evidence |
|---|---|---|
| Type-check (`npm run lint`) | PASS | Frontend and `apps/api` |
| Frontend build | PASS | `VITE_API_V1_URL=https://campusmove-api.example.com npm run build` |
| API build | PASS | `npm run api:build` |
| Full test suite | PASS, 514 of 514, 0 skipped, 60 files (473 baseline plus 41 startup-retry and recovery tests) | PostgreSQL 16 plus verified TLS, CI-equivalent setup |
| Full test suite on PostgreSQL 18 | PASS, 514 of 514, TLS | Local PostgreSQL 18.7 (embedded binaries). CI matrix added for 16 and 18 |
| Clean install from lockfile | PASS | `npm ci` on the recovered branch |
| API health endpoints (local, built bundle, TLS database) | `/healthz` 200; `/readyz` 503 `NO_CAMPUS_PROVISIONED` on an empty database | Expected. `/healthz` is the Render health check |
| Browser before-state (Chromium 158, public routes, 390 and 1280 px) | No horizontal overflow; no console errors on landing and roles | Screenshots in `qa/before/`. Chrome 109 itself was not run |
| Production frontend deployment | READY at `d6b36f9` | Vercel project `campus-bus`, production target |
| Production API deployment | Succeeded at `d6b36f9` (2026-11-28 08:35 UTC) | Render service `CampusBus`, auto-deploy on `main` |
| Production database schema | `v1` tables present | Neon project `CampusBus` (PostgreSQL 18) |
| Production data (read-only counts) | 1 campus, 4 users, 1 bus, 1 route, 1 trip | Neon, single branch and endpoint. Readiness query passes against this endpoint |
| Production restarts | Two instance restarts on 2026-12-02 (11:37 and 15:01 UTC). The 15:01 restart logged `startup failed: Connection terminated due to connection timeout` | Root cause: one-attempt schema step against a 1-second pool connect timeout. Retry added (see below) |

The sandbox cannot reach the production hostnames directly. HTTP checks of `/healthz` and `/readyz` against production are therefore NOT TESTED.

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
| GitHub write access | Connector returns 403 on branch creation. Identity is `nitishdotdev`. | The GitHub App lacks write permission on `nitishdotdev/CampusBus`. Grant Contents and Pull requests write access, then retry. |
| Render service name | Live service is `CampusBus` (`srv-danrh2o473hc73af7020`). `render.yaml` says `campusmove-api`. | Documented in `render.yaml` and `PRODUCTION_BOOTSTRAP.md`. Not renamed, to avoid a duplicate service on Blueprint sync. |
| Database version | CI tests PostgreSQL 16 and 18. Neon production runs 18. | Confirm the matrix passes on GitHub once write access is restored. |
| Legacy `public` schema tables in Neon | Present alongside `v1`. | Keep until a verified migration and backup exist. Do not drop. |
| Vercel custom domain | `campus-bus-delta.vercel.app` is the documented URL. Not verified from the sandbox. | Confirm the alias in the Vercel dashboard. |
| Design system | Current palette retained: indigo/slate, Plus Jakarta Sans. | See `docs/DESIGN_SYSTEM.md`. |
| Physical-device GPS, background tracking limits | Browser tracking stops when the page is suspended. | Document in the driver runbook. Do not claim background tracking. |

## Next PRs

1. Design tokens: centralize existing indigo/slate values and component classes without visual change.
2. Application redesign, applied in slices per role: public, student, driver, admin.
3. Production hardening: health-check configuration, PostgreSQL 18 CI, legacy cleanup plan.
4. Physical GPS acceptance, once devices and an authorized tester are available.
