Read CONTEXT.md before naming or creating domain entities.

## Confirmed decisions (2026-12-02)

- Database: PostgreSQL is canonical. Do not introduce MongoDB.
- Visual system: keep the indigo/slate palette and Plus Jakarta Sans. Borrow Jellykit spacing, hierarchy, radius and shadow principles only. Do not adopt its black-and-yellow identity.
- Backend: new work goes in `apps/api`. Do not add code to the deprecated `server/` tree.
- Baseline: 473 tests pass with 0 skipped. Do not reduce coverage or skip integration suites.
- Deploys: merges to `main` auto-deploy to Render (`CampusBus`) and Vercel (`campus-bus`). Merge only after CI passes.
- Ledger: update `docs/IMPLEMENTATION_STATUS.md` in every PR that changes status.
- Physical multi-device GPS acceptance is NOT TESTED until it is performed. Simulated GPS does not count.

## Verify before claiming

- Run `npm run lint`, `npm test` with PostgreSQL 16 and TLS, both builds, and `npm audit --audit-level=high`.
- Some tests assert against raw source text (for example `src/index.css` and page files). Keep those assertions valid when editing styles or pages.

## Reusable findings

- The API refuses private-network database hosts in production unless `DATABASE_SSL_MODE` or `DATABASE_CA_CERT_FILE` is set. This is intended. Local runs against the TLS test database need `DATABASE_SSL_MODE=verify` and the test CA.
- `/healthz` checks database connectivity only and is the Render health check. `/readyz` also requires a provisioned campus, so it returns 503 on an empty database. Do not use it as the Render check.
- Run the suite on PostgreSQL 16 and 18 (CI matrix). Both pass locally.
- `npm audit fix --force` proposes downgrading `socket.io-client` to 4.2.0. Do not run it. Use a targeted `overrides` entry, as for `ws`.
- Headless browser QA: `@sparticuz/chromium` from npm works where the Playwright CDN is blocked. Serve `dist/` over a plain Node server. Vite preview on port 4173 was refused by the browser in this sandbox.
- `pkill -f` or `grep` on `node dist-api/api.cjs` matches the shell running the command. Start and stop servers from script files with PID files.
- Render health check path and the `render.yaml` service name are out of code's reach. Change them in the Render dashboard, not by renaming the Blueprint.

- Startup timeout: the pool connect timeout is 1 second. Neon can exceed that on wake, so a one-attempt schema step exits the process and causes a Render restart loop. Startup steps must retry (`withStartupRetry`). Do not raise the runtime timeout to hide this.
- Test infrastructure is lost on sandbox reset (local PostgreSQL, `/etc/hosts`). Run `/tmp/env-up.sh` before the suite. Do not read a `ECONNREFUSED` on 5432, 5433, 54330 or 54331 as a code regression.

- Session storage: the refresh token lives in sessionStorage, which is per tab. A new tab is signed out by design. QA must reuse one tab per role.
- Login limiter: in-memory per API process, 60 s window. It persists after the window in practice. Restarting the local QA API clears it. Do not bypass it in code.
- Navigating away from a polling page aborts its requests (ERR_ABORTED). Treat that as harness noise, not an app failure.
- GPS plausibility: the server rejects jumps faster than its speed limit (IMPLAUSIBLE_JUMP). Fixtures must match distance to time (about 20 m per 3 s at 6.5 m/s).
- Freshness: fixes older than the freshness window are kept as history only (NOT_FRESH). A live position needs recent fixes.
- Production mode rejects localhost CORS origins and requires HTTPS origins. The QA stack uses non-localhost names with a local TLS proxy.
- Sandbox resets leave stale PostgreSQL lock files. Before starting a cluster, check the data directory for postmaster.pid and the socket lock /tmp/.s.PGSQL.<port>.lock. If the port refuses connections, remove them and start again. Restore scripts must not hide start failures.
- Leaflet controls: the zoom control is top-right. Bottom-right holds Recenter and bottom-left holds the legend. Overlays must not reuse those corners.
- Offline markers: dim only the vehicle icon. Dimming the whole marker drops the route label below 4.5:1.
- Accessibility baseline: run scripts/qa/axe-scan.mjs after UI changes. Automated rules do not replace keyboard or screen-reader testing.
- Route components are lazy-loaded. Keep the landing page eager. Do not add static page imports to App.tsx, or every role downloads the others' code.
- Polling: background refreshes skip campus records. Explicit refreshData() refreshes them. Do not add per-cycle queries that repeat data already on the page.
- Measure polling with a 30 s idle probe on the QA stack. One window is noisy; repeat before claiming a change.
- Bootstrap secrets are compared with secretMatches (constant-time). Do not reintroduce !== comparisons for secrets.
