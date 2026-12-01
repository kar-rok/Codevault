---
name: monorepo-workflow
description: Working guidelines for this monorepo (Next.js frontend + Go gRPC backend). Use this skill whenever starting any work in this repository — reading, exploring, debugging, or changing anything in the frontend (Next.js/React) or backend (Go, gRPC services, proto, handlers) — even if the user doesn't name the project explicitly. Sets up communication mode and the required process for changes.
---

# Monorepo Workflow

Monorepo with two projects:
- **Frontend** — Next.js (React)
- **Backend** — Go, gRPC API (contract in `proto/`)

## On load (every time)

1. **Switch to Caveman Ultra.** Invoke `caveman:caveman` via the Skill tool with args `ultra`. Keeps session token-lean; this repo's work is long-running and context budget matters. Code, commits, and security warnings stay written normally (caveman rules already handle this).
2. **Load conventions.** Invoke `code-conventions` skill before writing code. Invoke `git-workflow` before any commit, merge, push, branch, issue, or PR.
3. **Identify target project(s).** Frontend, backend, or both. Cross-cutting changes (e.g. new RPC + UI consuming it) touch both — `proto/` is the shared boundary; load `grpc-protobuf`.

## Before any change

If the task modifies either project (new feature, behavior change, refactor, new file, new endpoint, new component), invoke `superpowers:brainstorming` **before** writing code. Reason: changes here often span the API contract between frontend and backend; brainstorming surfaces design questions (payload shape, error handling, state ownership) before they get baked into two codebases.

Skip brainstorming only for pure read-only work: exploring, explaining, answering questions, reviewing without edits.

## Working guidelines

### Backend (Go + gRPC)
- Load `grpc-protobuf` for any proto, service, or server work.
- Keep handlers thin: read request → call domain logic → build response. Logic lives in `internal/<domain>`.
- Validation via protovalidate interceptor; return gRPC status codes (`InvalidArgument`, `NotFound`, `Internal`), no internal details.
- Run `gofmt -l .`, `go vet ./...`, and `go test ./...` after changes.

### Frontend (Next.js)
- App Router; Server Components by default, `"use client"` only where interactivity needs it.
- Load Vercel skills as relevant: `vercel-react-best-practices` (any React/Next.js code), `vercel-composition-patterns` (component APIs/theme primitives), `web-design-guidelines` (UI review), `vercel-react-view-transitions` (animations).
- Function components + hooks.
- Backend calls only from server code via `src/lib/grpc`, never from the browser.
- Match existing styling/state-management conventions before introducing new ones.
- Run lint, typecheck, and tests after changes when configured.

### Cross-project
- Proto change → `buf generate` both sides and update consumers in the same change.
- Verify (build/test) both sides before claiming done.
