# Bun + Next.js Frontend Setup — Design

## Intent
Minimal Next.js app on Bun, giving the project skills real code to be tested against.

## Goals
- `frontend/` Next.js app (App Router, TypeScript, `src/`), Bun as package manager + runtime.
- Biome for lint/format (no ESLint/Prettier).
- Vitest + React Testing Library + jsdom, one example test.
- Tailwind CSS; theme tokens in `src/theme/` exposed via Tailwind `@theme`.
- Themed `Button` primitive in `src/components/ui/` used on home page.

## Non-goals
Go backend, Bun workspaces, deployment, real features.

## Approaches
- **Single app in `frontend/` (picked)** — least setup, matches current need.
- Bun workspaces (`apps/web`, `apps/api`) — premature with one JS package.
- Also scaffold Go backend now — no consumer yet.

## Decisions
- Styling: Tailwind (user choice).
- Done = `bun run build`, `bun run lint`, `bun run test` pass.
