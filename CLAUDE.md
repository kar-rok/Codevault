# CLAUDE.md

Codevault: a mock game-key marketplace built as internship homework. Next.js
16 frontend on Vercel, Go gRPC backend on Coolify. All data is mock. See
[README.md](README.md) for the stack and setup.

## Start here

- Load the `monorepo-workflow` skill on any work in this repo. It routes to
  the other project skills in `.claude/skills`:
  - `code-conventions`
  - `git-workflow`
  - `database`
  - `grpc-protobuf`
  - `protobuf`
  - the vendored Vercel React skills
- Any change (feature, behavior, refactor, new file or endpoint) starts with
  `superpowers:brainstorming`. The flow is: design doc in
  `docs/superpowers/specs`, engineer approval, plan in
  `docs/superpowers/plans`, then build with tests first.
- Next.js 16 differs from older versions. Read
  `frontend/node_modules/next/dist/docs/` before writing Next code.
- Keep `CONVERSATION.md` updated with `## User` / `## Claude` entries for each
  exchange.

## Commands

| Where | Command |
|---|---|
| backend | `make dev` (Postgres + Redis, migrate, run), `make sqlc`, `gofmt -l .`, `go vet ./...`, `go test ./...`, `go test -tags integration ./...` |
| frontend | `bun dev`, `bun run lint`, `bun run test`, `bun run build`, `bun run test:status`, `bun run audit` |
| root | `buf lint`, `buf generate`, `buf breaking --against ".git#ref=origin/dev"` |

Delete `frontend/.vitest/` before running lint or tests.

## Rules

**Git**
- Never commit to `dev` or `prod`. Work on `feat|fix|refactor/ISSUE-<id>`,
  branched from `dev`, tracked by a GitHub issue.
- Commits: `<type>(<frontend|backend|repo>/<area>): <summary>`, present tense.
- Squash to one commit only after the engineer has tested and agreed. Ask
  before you push, open a PR or merge.
- Never merge while CI is red or pending.
- After a merge: close the issue with a comment, then delete the branch
  locally and on origin.
- Keep the repo private until the project is finished.

**Database**
- Any schema change (column, index, ON DELETE, timestamp) needs engineer
  sign-off first.
- Every schema change needs a goose migration, `make sqlc` run from
  `backend/`, and a check of `db/seed.sql`.
- Queries go through sqlc only. Every new input gets a case in the
  SQL-injection suite.
- Internal `_id` values never leave the backend; use the public ids.

**Shared machine**
- The engineer's dev servers use ports 5432, 6379, 3000 and 50051. Don't
  touch them, don't run `make db-seed` on their database, and never use
  `pkill -f` or `killall`.
- Use your own ports. The audit stack (`cv-audit`) uses 55432/56379, backend
  :50151 and Next :3130.

**Production is a mock**
- The backend drops and re-seeds its schema when `seed.sql` changes
  (`MOCK_RESEED_ON_SEED_CHANGE`). This is acceptable only because every
  record is mock.
- Label it as mock-only wherever it appears. Never do it to a real
  production database.

**Secrets**
- No secrets or email addresses in the repo or in logs.
- `.env*` files stay local; only `.env.example` is committed.

**Style**
- Minimal comments and small functions.
- No placeholder links or stub UI that does nothing. Remove a link rather
  than point it nowhere.
- Shared theme tokens and primitives in the frontend.
