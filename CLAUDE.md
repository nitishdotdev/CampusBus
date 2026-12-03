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
