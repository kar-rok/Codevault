---
name: grpc-protobuf
description: Project conventions for the gRPC/Protobuf contract between the Go backend and the Next.js frontend. Use this skill whenever touching proto/, buf.yaml, buf.gen.yaml, generated code (backend/gen, frontend/src/gen), Go gRPC services/handlers/server wiring, or frontend code that calls the backend (src/lib/grpc, Server Actions) — even for a one-field change or when the user just says "add an endpoint" or "call the backend".
---

# gRPC + Protobuf Conventions

General proto/buf knowledge lives in the vendored `protobuf` skill — load it for proto design and protovalidate details. This skill covers what is specific to this repo.

## Flow

```
Browser ──(Server Action)──▶ Next.js server ──(gRPC, HTTP/2)──▶ Go backend
```

The browser never calls Go. Only server code (Server Actions, Server Components) calls Go, and only through `frontend/src/lib/grpc`.

## Layout

```
buf.yaml / buf.gen.yaml / buf.lock    # repo root
proto/codevault/<domain>/v1/<resource>_service.proto
backend/gen/...                       # generated Go (committed)
frontend/src/gen/...                  # generated TS (committed)
```

- Package `codevault.<domain>.v1`. Go import `github.com/Trol/Codevault/backend/gen/codevault/<domain>/v1`.
- Never hand-edit `backend/gen` or `frontend/src/gen`. Change the proto and regenerate.

## API design

- Resource-style (Google AIP): services named after resources (`<Resource>Service`), standard verbs `Get`, `List`, `Create`, `Update`, `Delete`.
- One `<Method>Request` / `<Method>Response` message per RPC, even when empty.
- Unary RPCs only. No streaming.
- Every field gets protovalidate constraints; cross-field rules use message-level CEL.
- No implicit defaults in proto — callers send explicit values (proto3 zero values are ambiguous).
- Breaking change → new `v2` package. Never break `v1` in place.

## Workflow after any proto change

```bash
buf format -w && buf lint && buf generate
buf breaking --against '.git#branch=dev'   # when changing an existing schema
```

Regenerated Go and TS go in the same change as the proto, along with updated consumers on both sides.

## Backend (Go)

- `internal/<domain>`: logic + thin handler (read request → call logic → build response). Inject randomness, clocks and stores for tests.
- `internal/server`: builds `*grpc.Server` with the protovalidate interceptor, registers services and health. Reflection only via `Options{Reflection: true}`, set when `APP_ENV=development` — never expose it in production.
- Errors → status codes: validation → `InvalidArgument` (interceptor handles it), missing resource → `NotFound`, anything unexpected → `Internal`. Never put internal details in status messages.
- Tests: `bufconn` in-memory server per test.
- Debug: `APP_ENV=development go run ./cmd/server`, then `grpcurl -plaintext localhost:50051 list`.

## Frontend (Next.js)

- `src/lib/grpc/client.ts` (`import "server-only"`): one `<resource>Client()` per service, created once at module scope and reused (one HTTP/2 connection), using `createGrpcTransport` from `@connectrpc/connect-node`.
- Server Actions return `{ ok: true; ... } | { ok: false; error: string }`. Catch every error, log it server-side, and return a user-safe message. Never throw to the client.
- Tests: mock `@/lib/grpc/client`; Server Action tests use `// @vitest-environment node`. Vitest aliases `server-only` to a stub.

## Configuration

| Side | Env var | Default |
|------|---------|---------|
| backend | `GRPC_ADDR` | `:50051` |
| backend | `APP_ENV` | unset (`development` enables reflection) |
| frontend | `BACKEND_GRPC_URL` | `http://localhost:50051` |

These two must point at the same address. Documented in each project's `.env.example`.
