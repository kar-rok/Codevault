# AGENTS.md

Instructions for AI coding agents (Codex, Cursor, Copilot, Claude Code and
others) working in this repository.

The full rules are in [CLAUDE.md](CLAUDE.md). They apply to every agent, not
only Claude. This file is the short version, with notes for tools that can't
load Claude Code skills.

## Project

Codevault is a mock game-key marketplace built as internship homework. All
data is mock. Stack and setup are in [README.md](README.md).

| Directory | What it is |
|---|---|
| `frontend/` | Next.js 16, React 19, Bun, Biome, Vitest |
| `backend/` | Go gRPC server: sqlc, goose, pgx, Redis |
| `proto/` | buf contract, generated into `backend/gen` and `frontend/src/gen` |

## Skills are plain Markdown

`.claude/skills/<name>/SKILL.md` files hold the project conventions. If your
tool can't load skills, read these files directly before working in their
area.

| Skill | Read it before you touch |
|---|---|
| `monorepo-workflow` | any work in this repo |
| `code-conventions` | any code |
| `git-workflow` | a branch, commit, PR, merge or issue |
| `database` | `backend/db/`, SQL, the seed, `sqlc.yaml` |
| `grpc-protobuf` and `protobuf` | `proto/`, generated code, gRPC calls |

Vendored skills (`vercel-*`, `web-design-guidelines`, `protobuf`) come from
upstream. Don't edit them; see `.claude/skills/VENDORED.md`.

## Must-follow rules

- **Process.** Design before code. Write a design in
  `docs/superpowers/specs`, get the engineer's approval, then write a plan in
  `docs/superpowers/plans`.
- **Branches.** Never commit to `dev` or `prod`. Use `feat|fix|refactor/ISSUE-<id>`,
  branched from `dev`.
- **Commits.** `<type>(<frontend|backend|repo>/<area>): <summary>`.
- **Merging.** Squash, push, PR or merge only when the engineer agrees.
- **Schema changes** need the engineer's sign-off, a goose migration,
  regenerated sqlc code, a check of the seed, and SQL-injection tests for any
  new input.
- **Internal IDs.** Internal `_id` values never leave the backend.
- **Next.js 16.** Read `frontend/node_modules/next/dist/docs/` before writing
  Next.js code. APIs differ from older versions.
- **Ports.** Never stop processes you didn't start, and stay off ports 5432,
  6379, 3000 and 50051.
- **Secrets.** No secrets, real personal data or email addresses in code,
  commits or logs.

## Verify before you claim done

```sh
cd backend  && gofmt -l . && go vet ./... && go test ./... && go test -tags integration ./...
cd frontend && rm -rf .vitest && bun run lint && bun run test && bun run build
buf lint && buf generate   # generated code must be unchanged
```
