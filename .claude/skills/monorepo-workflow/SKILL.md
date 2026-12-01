---
name: monorepo-workflow
description: Working guidelines for this monorepo (Next.js frontend + Go REST backend). Use this skill whenever starting any work in this repository — reading, exploring, debugging, or changing anything in the frontend (Next.js/React) or backend (Go, REST API, handlers, routes, services) — even if the user doesn't name the project explicitly. Sets up communication mode and the required process for changes.
---

# Monorepo Workflow

Monorepo with two projects:
- **Frontend** — Next.js (React)
- **Backend** — Go, REST API

## On load (every time)

1. **Switch to Caveman Ultra.** Invoke `caveman:caveman` via the Skill tool with args `ultra`. Keeps session token-lean; this repo's work is long-running and context budget matters. Code, commits, and security warnings stay written normally (caveman rules already handle this).
2. **Load conventions.** Invoke `code-conventions` skill before writing code. Invoke `git-workflow` before any commit, merge, push, branch, issue, or PR.
3. **Identify target project(s).** Frontend, backend, or both. Cross-cutting changes (e.g. new endpoint + UI consuming it) touch both — treat API contract as the shared boundary.

## Before any change

If the task modifies either project (new feature, behavior change, refactor, new file, new endpoint, new component), invoke `superpowers:brainstorming` **before** writing code. Reason: changes here often span the API contract between frontend and backend; brainstorming surfaces design questions (payload shape, error handling, state ownership) before they get baked into two codebases.

Skip brainstorming only for pure read-only work: exploring, explaining, answering questions, reviewing without edits.

## Working guidelines

### Backend (Go + REST)
- Keep handlers thin: parse/validate request → call service → write response.
- Business logic in service layer; data access separate from handlers.
- Consistent JSON error shape across endpoints.
- Use proper HTTP status codes and REST conventions (plural resource nouns, verbs via HTTP methods).
- Run `gofmt`/`go vet` and `go test ./...` after changes.

### Frontend (Next.js)
- App Router; Server Components by default, `"use client"` only where interactivity needs it.
- Load Vercel skills as relevant: `vercel-react-best-practices` (any React/Next.js code), `vercel-composition-patterns` (component APIs/theme primitives), `web-design-guidelines` (UI review), `vercel-react-view-transitions` (animations).
- Function components + hooks.
- Keep API calls in a dedicated layer, not scattered in components.
- Match existing styling/state-management conventions before introducing new ones.
- Run lint, typecheck, and tests after changes when configured.

### Cross-project
- Changing an endpoint's request/response shape → update frontend consumers in same change.
- Verify (build/test) both sides before claiming done.
