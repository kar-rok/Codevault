# Stream H: re-seed the mock database when the seed changes

Issue #38, branch `feat/ISSUE-38`, after stream G. Same PR.

> **Mock environment only.** Codevault's "prod" is a demo running on mock data
> (no real customers, money or keys). Wiping it on deploy is acceptable **only
> because of that**. A real production database must never be dropped or
> re-seeded automatically. Anyone reusing this code for a real shop removes
> this feature first. This warning is repeated in the code, the startup log
> line and `docs/deploy.md`.

## Intent

Prod was seeded on 2026-12-04. Redeploys only migrate, so later `seed.sql` changes never reach it. The user wants the mock database rebuilt from the current seed automatically whenever the seed changes.

## Decisions (user, 2026-12-08)

- Auto re-seed on seed change, chosen over a one-time manual wipe and over no wipe, with the data-loss trade-off stated.
- Migration `0014` (`seed_state`) signed off, shape below.
- It must be marked everywhere as mock-only, never something to do to a real prod database.

## Approaches

1. **Chosen: hash the embedded seed; on mismatch, drop the schema, re-migrate and re-seed.** A clean rebuild that includes data inserted by migrations (e.g. the 0008 redeem codes).
2. A one-time manual `DROP SCHEMA` before this deploy. Rejected by the user in favour of automation.
3. TRUNCATE and re-seed. Rejected: it would lose the rows that migrations insert.

## Design

- **Migration 0014:**
  ```sql
  -- +goose Up
  CREATE TABLE seed_state (
      id boolean PRIMARY KEY DEFAULT true CHECK (id),
      sha256 text NOT NULL,
      seeded_at timestamptz NOT NULL DEFAULT now()
  );
  -- +goose Down
  DROP TABLE seed_state;
  ```
- **Bootstrap** (`internal/bootstrap`), all under the existing advisory lock:
  - Migrate as today.
  - If the database was fresh (`before == 0`) and seeding is on: seed, then store `sha256(seed.sql)`.
  - Else, if mock re-seed is on and the stored hash differs from the embedded seed's (or no row exists):
    1. log the warning;
    2. `DROP SCHEMA public CASCADE; CREATE SCHEMA public;`;
    3. migrate from zero;
    4. seed;
    5. store the hash.
  - **Before** dropping anything, check that the current role owns schema `public` (`pg_namespace.nspowner = current_user`). If not, log `bootstrap: mock re-seed skipped: role does not own schema public` and start on the existing data, with no wipe and no hash update. A missing privilege must never take the site down.
  - Any failure after the drop returns an error, so the server does not start half-built. Coolify restarts it and the next start retries; the stored hash is written last.
- **Switch:** `MOCK_RESEED_ON_SEED_CHANGE`. When unset it defaults to on only with `APP_ENV=production`, otherwise off, so the developer's local database is never wiped by a backend start. `false` disables it. The `MOCK_` prefix states what it is.
- **Log line** on wipe (no DSN): `bootstrap: seed changed, wiping and re-seeding the MOCK database (never do this to a real production database)`.
- **Docs:** a `docs/deploy.md` section, "Mock re-seed": what triggers it, what it deletes (every account, session, order, wallet entry, cart), how to turn it off, and the mock-only warning.
- **First deploy after merge:** prod has no `seed_state` row, so it wipes and re-seeds once. After that, only a `seed.sql` change triggers it. The IGDB backfill (stream G) then refills the covers.

## Constraints

- Same as streams E–G. Any schema change beyond 0014: stop and ask.
- Tests (testcontainers):
  - fresh DB → seeded, hash stored;
  - same seed on restart → no wipe (a user-created row survives);
  - changed seed with the switch on → the row is gone, seed rows are present, migration-inserted rows are present, the new hash is stored;
  - switch off → no wipe even with a changed seed;
  - `APP_ENV` unset → defaults to off;
  - two concurrent starts → one rebuild, both start;
  - a failed seed → error, hash not updated.

## Left to the builder

The seed hash is taken over the exact embedded bytes. Test hooks for injecting a different seed.

## Results (2026-12-08)

Commits on `feat/ISSUE-38`:

- `fa32be8` feat(backend/db): remember which seed the database was built from (migration 0014 verbatim, `seedHash`, hash stored after every seed, `make sqlc` adds the `SeedState` model)
- `0ad0c9c` feat(backend/db): re-seed the mock database when the seed changes
- `584cf68` feat(backend/server): mock re-seed switch and deploy notes
- `7485244` test(frontend/audit): keep the mock re-seed off in the audit stack

Verification:

- `go vet ./...` and `go vet -tags integration ./...`: clean. `buf lint`: clean.
- Go unit: 98 passed (59 top-level), 0 failed. Includes `TestMockReseedDefaultsOffOutsideProduction`.
- Go integration: 284 passed, 4 failed on the first full run, all testcontainer start timeouts (Docker API deadline under load, not assertions) in `igdb`, `orders` and `sqli`; those three packages rerun once: 107 passed, 0 failed. `bootstrap`: 14 passed, including the 8 new tests (fresh seed stores hash, same seed no wipe, changed seed rebuilds, switch off, no schema ownership skips, failed re-seed keeps no hash and the next start retries, concurrent starts rebuild once, first deploy rebuilds once).
- `bun run audit`: exit 0, 0 Lighthouse misses. The audit backend logged `migrated v0→v14` and `seeded`, never the wipe line. Stack torn down; ports 3130, 50151, 55432 and 56379 free.

Deviations from the plan:

- Ownership check is `pg_has_role(current_user, nspowner, 'USAGE')`, not `nspowner = current_user`. From Postgres 15, `public` is owned by `pg_database_owner`, so the literal comparison is false for the database owner and for superusers, and the re-seed would always skip (in the test container and very likely in prod). The check now asks whether the role has the owner's privileges, which is what `DROP SCHEMA` needs.
- The audit stack runs with `APP_ENV=production` (the plan assumed it didn't), so `stack.sh` now sets `MOCK_RESEED_ON_SEED_CHANGE=false`. Its database is fresh each run, so it would not have wiped anyway; this makes it explicit.
- A never-migrated database is never "rebuilt": it is only seeded when `SEED_ON_FIRST_RUN` is on. On a later start with re-seed on and no stored hash, it is rebuilt and seeded regardless of `SEED_ON_FIRST_RUN` (documented in `docs/deploy.md`).
- `migrate` builds a fresh goose provider per call, because goose checks its version table once per provider and the rebuild drops it.

Open risks:

- After the rebuild, `public` is recreated by the app role without the default `USAGE` grant to `PUBLIC`. Harmless with a single role; any other read-only role on the mock database would lose access.
- The first prod deploy after merge wipes the demo once (no `seed_state` row), as decided.
