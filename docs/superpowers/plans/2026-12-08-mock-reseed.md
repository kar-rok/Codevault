# Stream H: Mock Re-seed Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On start, when the embedded `seed.sql` differs from the one the mock database was seeded with, the backend drops the schema, re-migrates and re-seeds. Prod only, switchable, and labelled mock-only everywhere.

**Architecture:** Migration 0014 adds the one-row `seed_state`. `bootstrap.Run` gains a `MockReseed bool` option and stores `sha256(dbfiles.Seed)` after every seed. `cmd/server` resolves the option from `MOCK_RESEED_ON_SEED_CHANGE` / `APP_ENV`.

**Tech Stack:** Go, goose, database/sql + pgx stdlib, testcontainers.

**Spec:** `docs/superpowers/specs/2026-12-08-mock-reseed-design.md` (read it first, including the mock-only warning).

## Global Constraints

- Branch `feat/ISSUE-38` only. Commits `<type>(<project>/<area>): <summary>` (project ∈ frontend/backend/repo) ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never push, amend or rebase.
- Never touch ports 3000, 5432, 6379, 50051 or the developer's dev DB; never `pkill -f`. testcontainers / `cv-audit` only. Never `make db-seed` on the dev DB.
- Schema: only migration `0014` exactly as in the spec. Anything else: stop and ask. `make sqlc` if queries change.
- The mock-only warning appears in: the code comment on the wipe function, the log line (exact text in the spec), `docs/deploy.md`, `backend/.env.example`.
- Logs never contain the DSN. No new dependencies.
- `export PATH=$HOME/go/bin:$PATH`; `rtk proxy grep` for raw grep; follow the `database`, `code-conventions` and `git-workflow` skills.

## Review Focus

1. **Developer's local backend with `APP_ENV` unset or `development`** → never wipes, whatever the seed hash. → `TestMockReseedDefaultsOffOutsideProduction` (config) + `TestNoWipeWhenSwitchOff` (bootstrap).
2. **Role doesn't own schema `public`** (managed Postgres) → skip with the log line, server starts on old data. → `TestReseedSkippedWithoutSchemaOwnership` (create the schema owned by another role in the container).
3. **Seed fails after the drop** → `Run` returns an error, `seed_state` hash not written, so the next start retries. → `TestFailedReseedKeepsOldHash` (inject a broken seed).
4. **Two replicas start together on a changed seed** → exactly one rebuild; the second sees the new hash and does nothing. → `TestConcurrentStartsRebuildOnce`.
5. **Pre-0014 prod DB (migrated, seeded, no `seed_state`)** → first start with the switch on rebuilds once, second start doesn't. → `TestFirstDeployRebuildsOnce`.

---

### Task 1: Migration 0014 and seed hash bookkeeping

**Files:** Create `backend/db/migrations/0014_seed_state.sql`. Modify `backend/internal/bootstrap/bootstrap.go`, tests in `bootstrap_integration_test.go`.

**Interfaces:** `Options` gains `MockReseed bool` and an unexported test hook for the seed text (default `dbfiles.Seed`). `seedHash(seed string) string` = lowercase hex sha256 of the exact bytes.

- [ ] **Step 1: Failing tests:** `TestFreshSeedStoresHash` (fresh DB → seeded, `seed_state.sha256 == seedHash(dbfiles.Seed)`); `TestSameSeedNoWipe` (insert a user row, restart with `MockReseed: true`, row survives).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Migration verbatim; after seeding, `INSERT … ON CONFLICT (id) DO UPDATE SET sha256 = EXCLUDED.sha256, seeded_at = now()`. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(backend/db): remember which seed the database was built from`.

### Task 2: The mock rebuild

**Files:** Modify `backend/internal/bootstrap/bootstrap.go` (+ tests).

- [ ] **Step 1: Failing tests:** `TestChangedSeedRebuilds` (user row gone; seed rows present; a migration-inserted row present, e.g. a 0008 redeem code; new hash stored); `TestNoWipeWhenSwitchOff`; plus Review Focus 2–5.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement under the existing advisory lock on the same `conn`:
  1. after migrate, if `MockReseed && before != 0 && storedHash != seedHash`, check schema ownership (skip + log if not owned);
  2. log the spec's warning line;
  3. `DROP SCHEMA public CASCADE; CREATE SCHEMA public;`;
  4. goose `Up` from zero;
  5. exec seed;
  6. store the hash.
  Doc comment on the rebuild function: the mock-only warning from the spec.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(backend/db): re-seed the mock database when the seed changes`.

### Task 3: Switch, docs, verification

**Files:** Modify `backend/cmd/server/main.go`, `backend/.env.example`, `docs/deploy.md` (replace the "Data is never re-seeded or wiped" line and add a "Mock re-seed" section), spec Results.

**Interfaces:** `mockReseedFromEnv(getenv func(string) string) bool`: `MOCK_RESEED_ON_SEED_CHANGE` parsed with `strconv.ParseBool` when set (invalid → false, logged); unset → `APP_ENV == "production"`.

- [ ] **Step 1: Failing test `TestMockReseedDefaultsOffOutsideProduction`:** unset+production → true; unset+development → false; unset+unset → false; `false`+production → false; `true`+development → true; `garbage` → false.
- [ ] **Step 2:** Implement and wire into `bootstrap.Options`.
- [ ] **Step 3:** Full verification: go vet (plain and `-tags integration`), go unit + integration, `buf lint`, `bun run audit` exit 0 (the audit stack runs without `APP_ENV=production`; confirm it never logs the wipe line). Tear down; ports 3130/50151/55432/56379 free.
- [ ] **Step 4:** Commit `feat(backend/server): mock re-seed switch and deploy notes`, then append Results to the spec and commit `docs(repo/db): record stream h results`.
