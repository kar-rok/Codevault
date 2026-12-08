# Stream G: IGDB backfill in the backend

Issue #38, branch `feat/ISSUE-38`, after stream F. Same PR.

## Intent

The IGDB import is a hand-run dev tool (`backend/cmd/igdb-import`) that writes UPDATEs into the seed's `igdb` block and uploads covers to R2. It never ran with real keys: the block is empty, so every seeded game has no cover and a mock description, prod included. The user wants the data fetched server-side whenever products are seeded on prod. Prod was seeded on 2026-12-04 and won't seed again, so the fetch must also cover an already-seeded database.

## Decisions (user, 2026-12-08)

- Fetch server-side, triggered by seeding on prod. Built as: the backend fills games IGDB hasn't checked yet, after migrate/seed, on every start.
- Migration `0013` (`products.igdb_checked_at`) signed off, shape below.
- `TWITCH_CLIENT_ID` / `TWITCH_CLIENT_SECRET` are set in prod (the user added them), alongside the `R2_*` keys.

## Approaches

1. **Chosen: backfill on every backend start, with a checked marker.** It covers a fresh seed and the existing prod DB alike. Unmatched games are not retried.
2. Run only right after a seed. Rejected: prod is already seeded, so it would never run there.
3. Backfill keyed on `image_key IS NULL`, with no migration. Rejected: unmatched games are re-queried on every deploy.

## Design

- **Package** `backend/internal/igdb`: the Twitch token, `FindGame`, the rate limiter (4 req/s), `fetchCover` and the S3/R2 uploader all move here from `cmd/igdb-import`, with their tests. `Backfill(ctx, pool, client, uploader) (Result, error)`:
  - takes a session-level `pg_try_advisory_lock` (its own key, not bootstrap's); if another replica holds it, it returns;
  - lists products in category `games` with `igdb_checked_at IS NULL`;
  - games sharing a name are queried once per run;
  - a match: the cover is uploaded as `covers/<slug>.webp`, then one UPDATE sets `image_key`, `description` (when the summary isn't empty), `release_date`, `publisher`, `developers` (each only when IGDB has it) and `igdb_checked_at = now()`, the same fields the tool wrote;
  - no match: only `igdb_checked_at = now()`;
  - a transient failure (network, 5xx, token, upload): it logs the slug and error class (no secrets, no response bodies), leaves the product unchecked, and stops the run; the next start retries;
  - it logs one summary line: checked, matched, unmatched.
- **Server wiring** (`cmd/server`): after `bootstrap.Run`, if the Twitch and R2 keys are all set, the backfill runs in a goroutine and never blocks serving or readiness. With any of them missing, it logs one line and skips; dev, CI and tests behave as today. Shutdown cancels its context.
- **Removed:** `cmd/igdb-import` (including the seed-block rewriting) and the empty `BEGIN/END igdb` markers in `db/seed/seed.sql`. The README/env notes that mention the tool are updated with the end-of-project docs.
- **Frontend:** no change. A product without a cover keeps the existing text tile until it is filled. The catalog cache picks up new data on its normal expiry.

## Migration 0013 (signed off 2026-12-08)

```sql
-- +goose Up
ALTER TABLE products ADD COLUMN igdb_checked_at timestamptz NULL;
-- +goose Down
ALTER TABLE products DROP COLUMN igdb_checked_at;
```

Existing rows stay NULL, so they are all checked on the first start. Then `make sqlc`. Seed: only the `igdb` marker lines are removed.

## Constraints

- Same as streams E/F: ports, commits, no secrets in logs, no new dependencies (the S3 client is already in go.mod for the tool), `_id` never leaves the backend.
- Any schema change beyond 0013: stop and ask.
- Tests (recorded fixtures and fake HTTP, never real IGDB):
  - a match fills the fields and marks the product checked;
  - no match marks it checked only;
  - a transient error leaves it unchecked and stops the run;
  - a second run skips checked products;
  - two concurrent runs: only one does work;
  - missing keys skip without error;
  - a non-game product is untouched;
  - a summary with SQL/HTML metacharacters is stored as text.

## Left to the builder

The advisory lock key value, log wording, and per-run batching.

## Results (2026-12-08)

Commits on `feat/ISSUE-38`: `a2d8df8` (package move, migration 0013, queries),
`bcbf2c3` (`Backfill`), `04d9d1f` (server wiring, tool and seed markers
removed, `docs/deploy.md`), `87cadd1` (audit stack keeps the backfill off).

Verification:

- `go vet ./...` (plain and `-tags integration`): clean. `buf lint`: clean.
- Go unit: 91 passed, 0 failed (`internal/igdb` 12).
- Go integration (`-tags integration ./...`): 272 passed, 1 failed on the first
  run. The failure was `wallet/TestListTransactionsPagesAndFilters`: the Redis
  testcontainer timed out on the Docker socket ("context deadline exceeded")
  before the test ran. Rerun of `internal/wallet` alone: 11/11 passed. Flaky
  infrastructure, unrelated to this stream. `internal/igdb`: 16 integration
  tests and subtests (backfill 9 + 6 subtests, MinIO upload 1); `internal/sqli`
  igdb: 2.
- `bun run audit`: exit 0. Links 182 checked, 0 failed; mobile 0 failures;
  Lighthouse 0 misses (payment BP 77 accepted as before). The audit backend
  logged `igdb backfill: off (twitch and r2 keys missing)`. Stack torn down;
  ports 3130/50151/55432/56379 free.

Schema: only migration 0013, verbatim. Seed: only the two marker lines (and the
blank line after them) removed.

Deviations from the plan:

- The rest of `cmd/igdb-import` (main, seed-block writer, their tests) was
  deleted in task 1, not task 3: its query (`ListCategoryProductNames`) is
  replaced in task 1, so keeping it would not build. The seed markers, docs
  and wiring stayed in task 3. The tool's importer and seed-block tests went
  with it; the MinIO upload test moved to `internal/igdb`.
- A cover IGDB refuses (4xx other than 408/429) or that isn't a usable WebP is
  not treated as transient: the game's text is stored without a cover and the
  game is marked checked (`TestBackfillStoresMatchWhenTheCoverIsGone`). As a
  transient error it would stop every run at that game forever. 5xx, 408, 429
  and network errors on the cover still stop the run.
- `Backfill` itself logs the summary and the stop line (slug, stage, error
  class); the server goroutine adds nothing. Its returned error (`StopError`)
  carries the same text only, never the underlying error's message.
- With no unchecked games, the run does not ask Twitch for a token.
- `ConfigFromEnv` reports `twitch and r2 keys missing` when both groups are
  incomplete (the plan named only the single-group reasons).
- Extra: `frontend/scripts/audit/stack.sh` starts the audit backend with blank
  Twitch keys, so a developer shell with real keys can't make the audit call
  IGDB; `backend/.env.example` lists the six variables, commented out.

Choices left to the builder: lock key `0x43562d49474442` ("CV-IGDB"); one
product per UPDATE, no batching; one HTTP client (30 s timeout) for Twitch,
IGDB and the image CDN.

Open risks:

- No skip list any more: the old tool's `-skip` for bad matches is gone. Games
  that IGDB matches wrongly (the plan noted in-game currency cards sit in
  `games`) get a wrong cover and text; the fix is a hand UPDATE, and clearing
  `igdb_checked_at` re-asks IGDB, which may match the same game again.
- A permanent IGDB search error for one name (e.g. a 400) would stop every
  run at that game, leaving later games unfilled. Not seen with the escaped
  queries; the log line names the slug.
- IGDB descriptions are stored verbatim (multi-line); the frontend renders
  them as text, unchanged. The old tool flattened them to one line.
- Prod: the first start after deploy checks every game in the background
  (about 33 searches at 4/s plus covers). New covers appear once the catalog
  cache entries expire.
