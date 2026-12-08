# Codevault

> **Mock site, for education purposes only.** Codevault is homework done for an
> internship. Nothing is for sale, no real keys exist, payments run in Stripe
> test mode, and all data is mock.

A game-key marketplace modelled on the buyer flow of a real key store:
landing page, categories, search, product page with vendor offers, cart,
checkout, key delivery with a scratch card, and an account panel.

Live: <https://codevault.karrok.lt>. Sign in with `test@codevault`, a mock
account that logs in straight away. Nothing about you is stored, and each demo
sign-in gets its own throwaway sandbox user.

## Architecture

```
Browser ──► Next.js 16 (Vercel, fra1) ──gRPC──► Go backend (Coolify, Germany)
              Server Components,                 │
              Server Actions, Better Auth        ├── PostgreSQL 18
                                                 ├── Redis 8 (cache, rate limits)
                                                 └── Cloudflare R2 (images)
```

- The browser never calls the backend. Only server code in
  `frontend/src/lib/grpc` does, with a client key in gRPC metadata.
- The contract lives in `proto/` (buf, protovalidate) and is generated for
  both sides.
- Cloudflare sits in front of the backend (WAF rules, Authenticated Origin
  Pulls).

The brief asks for a public URL on a free-tier service. The frontend is on the
Vercel free tier; the backend, Postgres and Redis are self-hosted on Coolify by
choice. `docker-compose.yml` still runs the whole stack locally. See
[docs/research/integrations-and-deployment.md](docs/research/integrations-and-deployment.md).

## Stack

| Area | What we use |
|---|---|
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Bun |
| Frontend libraries | Fuse.js (search), Lucide (icons), sharp (image resize, WebP), Better Auth (magic link, GitHub/Google, TOTP), Stripe Payment Element, Resend (email), Cloudflare Turnstile |
| Frontend tooling | Biome (lint, format), Vitest + Testing Library + vitest-axe, Playwright + Lighthouse (audit) |
| Backend | Go, grpc-go, protovalidate, pgx, sqlc, goose, go-redis, AWS S3 SDK (R2) |
| Backend tests | `go test`, testcontainers (Postgres, Redis), an SQL-injection e2e suite over every input |
| Contract | Protocol Buffers with buf (lint, breaking check, generate), ConnectRPC on the Next.js side |
| Data | PostgreSQL, Redis, Cloudflare R2 (MinIO locally), IGDB for game covers and descriptions |
| Hosting | Vercel (frontend), Coolify on a dedicated server (backend, Postgres, Redis), Cloudflare |
| CI | GitHub Actions: buf lint/breaking/generate, gofmt, go vet, sqlc diff, Go unit + integration tests, Biome, Vitest, build, HTTP status checks; semver release on `prod` |

### Credits: where the frontend ideas came from

Frontend web development libraries and tips were suggested by a friend of the
engineer. Among them:

- **sharp** for downscaling uploaded avatars and banners to WebP.
- **React hooks for perceived speed**: the cart felt slow because every change
  waited for the server and re-rendered the whole layout. The fix,
  `useOptimistic` plus a targeted `refresh()`, took add-to-cart from about
  327 ms to 10 ms under a 300 ms simulated delay.

Other sources: IGDB was found by searching for a video game library API, and
Resend comes from another project the engineer works on. The rest of the
stack (Go and gRPC, Postgres, Redis, R2, Better Auth, Turnstile, Stripe,
Coolify) was the engineer's own pick. The vendored agent skills in
`.claude/skills` come from
[vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) and
[bufbuild/claude-plugins](https://github.com/bufbuild/claude-plugins); see
[.claude/skills/VENDORED.md](.claude/skills/VENDORED.md).

## Run it locally

Needs Docker, Go, Bun and [buf](https://buf.build). sqlc and goose are only
needed for schema work.

```sh
# Backend: Postgres + Redis in Docker, migrations, seed, gRPC on :50051
cd backend
cp .env.example .env        # defaults work for local dev
make assets-up              # optional: MinIO stand-in for R2
make dev

# Frontend: http://localhost:3000
cd frontend
cp .env.example .env.local  # dev falls back to test keys where it can
bun install
bun dev
```

`docker compose up stripe-mock` gives the Stripe code a local fake. Real
Stripe, Resend, Turnstile, R2 and Twitch (IGDB) keys are optional in
development; [docs/deploy.md](docs/deploy.md) lists every variable.

## Tests

```sh
cd backend  && go test ./... && go test -tags integration ./...
cd frontend && bun run lint && bun run test && bun run build
cd frontend && bun run audit   # isolated stack: access control, dead links, Lighthouse, mobile
```

## Repository map

| Path | What |
|---|---|
| `frontend/` | Next.js app (`src/app/[lang]` routes, `src/components`, `src/lib`) |
| `backend/` | Go gRPC server (`cmd/server`, `internal/<domain>`, `db/migrations`, `db/queries`, `db/seed.sql`) |
| `proto/` | gRPC contract (`codevault.*.v1`) |
| `docs/superpowers/specs` | One design doc per feature |
| `docs/superpowers/plans` | The implementation plan for each design |
| `docs/research` | Reference-site study and integration decisions |
| `docs/deploy.md` | Production deploy guide |
| `docs/decisions.md` | What was cut, and how the engineer and Claude worked |
| `CONVERSATION.md` | Running log of the engineer's requests and Claude's replies |
| `CLAUDE.md`, `AGENTS.md` | Instructions for AI agents working in this repo |
| `CODE_OF_CONDUCT.md` | Code of conduct |

## How it was built

The engineer directed the work and Claude Code wrote most of the code: a
brainstorm, then a design doc, the engineer's approval, a plan, and an
implementation with tests. The engineer tested each change by hand before it
was squashed and merged. [docs/decisions.md](docs/decisions.md) records what
was cut along the way and why.
