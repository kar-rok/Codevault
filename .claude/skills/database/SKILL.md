---
name: database
description: Rules and commands for database work in this monorepo (PostgreSQL, goose migrations, sqlc queries, mock seed). Use this skill whenever touching backend/db/, sqlc.yaml, backend/internal/db, SQL queries, the seed, docker-compose Postgres, or anything that reads or writes the database — even for a one-column change or "just add an index".
---

# Database

PostgreSQL, accessed from Go via pgx/v5 + sqlc. Migrations with goose. Layout:

```
backend/db/migrations/NNNN_<name>.sql   goose up/down
backend/db/queries/*.sql                sqlc input
backend/db/seed/seed.sql                mock data (stand-in CMS)
backend/sqlc.yaml → backend/internal/db generated code (never edit by hand)
```

## Rules

1. **Never add or change schema "because it's needed".** Tables, columns, types, constraints, indexes, `ON DELETE`, timestamps — all of it. Propose the change to the engineer (what and why) and wait for sign-off before writing it. Why: the engineer owns the data model; silent additions accumulate into a schema nobody agreed to.
2. **Every schema change** = new goose migration (never edit one already applied) + `make sqlc` + update `db/seed/seed.sql` so mock data matches. All three in the same change.
3. **All data is mock.** The seed stands in for a CMS. Never put real data in.
4. **External ids only.** Products are addressed by `slug_id`, categories by `slug`. `_id` never leaves the backend (not in proto, not in logs returned to clients).
5. **Queries only through sqlc** (parameterised). No string-built or `fmt.Sprintf` SQL, ever.
6. **Every new database-facing input** gets added to the SQL-injection e2e suite (`backend/internal/sqli`), and that suite must pass (`go test -tags integration ./...`).
7. **Prices** are integer EUR cents, always the original price. Discounts are derived at read time, never stored.

## Commands (from `backend/`)

```
make dev          # db-up + db-migrate + run the gRPC server
make run          # run the gRPC server only
make db-up       # start Postgres (docker compose, repo root)
make db-migrate  # goose up
make db-seed     # load seed.sql (idempotent: truncates first)
make db-reset    # down to 0 → up → seed
make sqlc        # regenerate internal/db
```

`DATABASE_URL` comes from `backend/.env` (see `.env.example`). Tools: `go install github.com/sqlc-dev/sqlc/cmd/sqlc@latest`, `go install github.com/pressly/goose/v3/cmd/goose@latest`.
