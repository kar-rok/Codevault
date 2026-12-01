# Go gRPC Backend + First Server Action Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A button on the home page shows a random number (1–100) produced by a Go gRPC service, called from a Next.js Server Action.

**Architecture:** `proto/` holds the `codevault.random.v1` contract; `buf generate` emits Go (grpc-go) into `backend/gen` and protobuf-es v2 TS into `frontend/src/gen`. Go serves `RandomNumberService` with a protovalidate interceptor. The Server Action calls Go via `@connectrpc/connect-node` `createGrpcTransport`.

**Tech Stack:** buf CLI (remote plugins), protovalidate, Go 1.27 + `google.golang.org/grpc`, Bun + Next.js 16 + React 19, `@bufbuild/protobuf` v2, `@connectrpc/connect` + `@connectrpc/connect-node` v2, Vitest, Biome.

**Spec:** `docs/superpowers/specs/2026-12-01-go-grpc-backend-design.md`

## Global Constraints

- Package `codevault.random.v1`; file `proto/codevault/random/v1/random_number_service.proto`.
- `min`, `max`: int32, each in `[-1_000_000, 1_000_000]`; CEL message rule `this.min <= this.max`.
- Go module `github.com/Trol/Codevault/backend`; `go_package_prefix` `github.com/Trol/Codevault/backend/gen`.
- `GRPC_ADDR` default `:50051`; `BACKEND_GRPC_URL` default `http://localhost:50051`.
- Server Action always sends `min: 1, max: 100`.
- Validation errors → `codes.InvalidArgument`; unexpected → `codes.Internal`, no internal details.
- Generated code committed, never hand-edited; Biome excludes `src/gen/**`.
- Unary RPCs only. Browser never calls Go.
- Commits: `type(project/area): summary` per git-workflow; project ∈ `repo|backend|frontend`, area for proto = `repo/proto`.

## Review Focus

1. Go server down → Server Action returns `{ ok: false }`, never throws to client (pinned in Task 4 test `maps ConnectError to error result`).
2. Non-`ConnectError` thrown by client → still `{ ok: false }` with generic message (Task 4 test `maps unknown error to generic error`).
3. `min == max` → returns exactly that value (Task 2 test).
4. `min > max` / out-of-range fields → `InvalidArgument` from interceptor, handler not reached (Task 3 tests).
5. Double-click while pending → button disabled, single in-flight call (Task 5 test `disables button while pending`).

---

### Task 1: Proto contract + buf config + codegen

**Files:**
- Create: `buf.yaml`, `buf.gen.yaml`, `buf.lock` (via `buf dep update`), `proto/codevault/random/v1/random_number_service.proto`
- Create (generated): `backend/gen/codevault/random/v1/*.pb.go`, `frontend/src/gen/codevault/random/v1/random_number_service_pb.ts`

**Interfaces:**
- Produces: Go `randomv1.GetRandomNumberRequest{Min, Max int32}`, `randomv1.GetRandomNumberResponse{Value int32}`, `randomv1.RegisterRandomNumberServiceServer`, `randomv1.UnimplementedRandomNumberServiceServer`, `randomv1.NewRandomNumberServiceClient` (import `github.com/Trol/Codevault/backend/gen/codevault/random/v1`). TS: `RandomNumberService`, `GetRandomNumberRequestSchema`, `GetRandomNumberResponseSchema` from `@/gen/codevault/random/v1/random_number_service_pb`.

- [ ] **Step 1:** `go install github.com/bufbuild/buf/cmd/buf@latest`; `buf --version` → prints version.
- [ ] **Step 2:** Write `buf.yaml` (v2, `modules: [{path: proto}]`, `deps: [buf.build/bufbuild/protovalidate]`, lint `STANDARD`, breaking `FILE`). Run `buf dep update` → creates `buf.lock`.
- [ ] **Step 3:** Write proto per Global Constraints, doc comment on service/messages/fields, `option (buf.validate.message).cel` with id `min_lte_max`, message `"min must be less than or equal to max"`.
- [ ] **Step 4:** Write `buf.gen.yaml` (v2, managed on, `go_package_prefix` override, `disable` for `buf.build/bufbuild/protovalidate`; plugins `buf.build/protocolbuffers/go` + `buf.build/grpc/go` → `backend/gen` `opt: paths=source_relative`; `buf.build/bufbuild/es` → `frontend/src/gen` `opt: target=ts`).
- [ ] **Step 5:** `buf format -w && buf lint` → no output, exit 0.
- [ ] **Step 6:** `buf generate` → files above exist. Re-run → `git status` shows no new diff.
- [ ] **Step 7:** Commit `feat(repo/proto): add random number service contract`.

### Task 2: Go random logic

**Files:**
- Create: `backend/go.mod`, `backend/internal/random/generator.go`, `backend/internal/random/service.go`, `backend/internal/random/service_test.go`

**Interfaces:**
- Consumes: Task 1 Go types.
- Produces: `type Generator func(min, max int32) int32`; `func Uniform(min, max int32) int32` (math/rand/v2, inclusive); `func NewService(gen Generator) *Service`; `*Service` implements `randomv1.RandomNumberServiceServer`.

- [ ] **Step 1:** `cd backend && go mod init github.com/Trol/Codevault/backend`; `go get google.golang.org/grpc google.golang.org/protobuf`.
- [ ] **Step 2: Failing tests** in `service_test.go`:
  - `TestGetRandomNumberUsesGenerator`: gen returns 42 → `resp.GetValue() == 42`, gen received (1,100).
  - `TestUniformInclusiveRange`: 1000 calls `Uniform(1,3)` → all in [1,3], each of 1,2,3 seen.
  - `TestUniformMinEqualsMax`: `Uniform(7,7) == 7`.
- [ ] **Step 3:** `go test ./internal/random/...` → FAIL (undefined).
- [ ] **Step 4:** Implement. `Uniform` = `min + rand.Int32N(max-min+1)` (int64 math to avoid overflow at ±1e6 is unnecessary; range ≤ 2_000_001 fits int32).
- [ ] **Step 5:** `go test ./internal/random/...` → PASS.
- [ ] **Step 6:** Commit `feat(backend/random): add random number service`.

### Task 3: Go server wiring + bufconn tests + main

**Files:**
- Create: `backend/internal/server/server.go`, `backend/internal/server/server_test.go`, `backend/cmd/server/main.go`, `backend/.env.example`

**Interfaces:**
- Consumes: `random.NewService`, `random.Uniform`.
- Produces: `func New(gen random.Generator) (*grpc.Server, error)` — protovalidate unary interceptor (`github.com/grpc-ecosystem/go-grpc-middleware/v2/interceptors/protovalidate` + `buf.build/go/protovalidate`), registers service, health (SERVING), reflection.

- [ ] **Step 1: Failing tests** via `bufconn` + `randomv1.NewRandomNumberServiceClient`:
  - `TestGetRandomNumberSuccess`: gen returns 5, req (1,100) → value 5.
  - `TestGetRandomNumberMinEqualsMax`: gen=`random.Uniform`, req (9,9) → 9.
  - `TestGetRandomNumberMinGreaterThanMax`: req (10,1) → `status.Code(err) == codes.InvalidArgument`, gen not called.
  - `TestGetRandomNumberOutOfRange`: req (1, 1_000_001) → `InvalidArgument`.
- [ ] **Step 2:** `go test ./internal/server/...` → FAIL.
- [ ] **Step 3:** Implement `New`; `main.go`: read `GRPC_ADDR` (default `:50051`), listen, serve in goroutine, `signal.NotifyContext(SIGINT, SIGTERM)` → `GracefulStop`; log errors, exit 1 on listen failure. Small helper funcs.
- [ ] **Step 4:** `go test ./...` → PASS. `gofmt -l .` → empty. `go vet ./...` → clean.
- [ ] **Step 5:** `.env.example`: `GRPC_ADDR=:50051`.
- [ ] **Step 6:** Smoke: `go run ./cmd/server &` then `grpcurl -plaintext -d '{"min":1,"max":3}' localhost:50051 codevault.random.v1.RandomNumberService/GetRandomNumber` if grpcurl present (optional) → value 1–3; kill server.
- [ ] **Step 7:** Commit `feat(backend/server): add grpc server with validation`.

### Task 4: Frontend gRPC client + Server Action

**Files:**
- Modify: `frontend/package.json` (deps), `frontend/biome.json` (`files.includes: ["**", "!src/gen/**"]`), `frontend/vitest.config.ts` (alias `server-only` → `./test/server-only-stub.ts`)
- Create: `frontend/test/server-only-stub.ts` (empty export), `frontend/src/lib/grpc/client.ts`, `frontend/src/app/actions/random-number.ts`, `frontend/src/app/actions/random-number.test.ts`, `frontend/.env.example`

**Interfaces:**
- Consumes: TS `RandomNumberService` from Task 1.
- Produces: `randomNumberClient(): Client<typeof RandomNumberService>` in `@/lib/grpc/client`; `type RandomNumberResult = { ok: true; value: number } | { ok: false; error: string }`; `getRandomNumber(): Promise<RandomNumberResult>` in `@/app/actions/random-number`.

- [ ] **Step 1:** `bun add @bufbuild/protobuf @connectrpc/connect @connectrpc/connect-node server-only`. Apply Biome/Vitest config edits.
- [ ] **Step 2: Failing tests** (`// @vitest-environment node`, `vi.mock("@/lib/grpc/client")`):
  - `returns value on success`: client resolves `{value: 42}` → `{ ok: true, value: 42 }`; called with `{min:1,max:100}`.
  - `maps ConnectError to error result`: rejects `new ConnectError("down", Code.Unavailable)` → `{ ok: false, error: "Couldn't reach the number service. Try again." }`.
  - `maps unknown error to generic error`: rejects `new Error("x")` → same `ok:false` shape, `error` doesn't contain `"x"`.
- [ ] **Step 3:** `bun run test` → FAIL.
- [ ] **Step 4:** Implement client (`import "server-only"`, transport from `BACKEND_GRPC_URL ?? "http://localhost:50051"`, `httpVersion: "2"`) and action (`"use server"`; try/catch → result; single message constant for both errors).
- [ ] **Step 5:** `bun run test` → PASS. `bun run lint` → clean.
- [ ] **Step 6:** `.env.example`: `BACKEND_GRPC_URL=http://localhost:50051`.
- [ ] **Step 7:** Commit `feat(frontend/grpc): add random number server action`.

### Task 5: RandomNumberButton + page

**Files:**
- Create: `frontend/src/components/RandomNumberButton.tsx`, `frontend/src/components/RandomNumberButton.test.tsx`
- Modify: `frontend/src/app/page.tsx` (replace Secondary demo button with `<RandomNumberButton />`)

**Interfaces:**
- Consumes: `getRandomNumber`, `RandomNumberResult`, themed `Button`.
- Produces: `export function RandomNumberButton()`.

- [ ] **Step 1: Failing tests** (`vi.mock("@/app/actions/random-number")`):
  - `shows value after click`: resolves `{ok:true,value:7}` → click "Get random number" → text `7` visible.
  - `shows error on failure`: resolves `{ok:false,error:"boom"}` → `role="alert"` with `boom`.
  - `disables button while pending`: unresolved promise → button disabled, label "Rolling…"; second click → action called once.
- [ ] **Step 2:** `bun run test` → FAIL.
- [ ] **Step 3:** Implement: `"use client"`, `useTransition`, state `RandomNumberResult | null`; result in `<output aria-live="polite">`; error in `<p role="alert">`; theme tokens only.
- [ ] **Step 4:** `bun run test && bun run lint && bun run build` → all pass.
- [ ] **Step 5:** Commit `feat(frontend/random): add random number button`.

### Task 6: Skills

**Files:**
- Create: `.claude/skills/grpc-protobuf/SKILL.md`
- Modify: `.claude/skills/monorepo-workflow/SKILL.md` (description + intro + Backend section REST→gRPC; cross-project rule), `CONVERSATION.md` (append gRPC exchanges)

- [ ] **Step 1:** Write `grpc-protobuf` with every bullet from spec §Skills plus config pair (`GRPC_ADDR`/`BACKEND_GRPC_URL`). Pushy description: triggers on proto, buf, gRPC, backend API, Server Action calling Go.
- [ ] **Step 2:** Rewrite monorepo-workflow backend section: thin handlers, gRPC status codes, `go test ./...`, load `grpc-protobuf`; cross-project: proto change → `buf generate` both sides same change.
- [ ] **Step 3:** Skill test on real code: `grep -rn "REST" .claude/skills/monorepo-workflow` → no hits; full check — `buf lint`, `buf generate` no diff, `cd backend && gofmt -l . && go vet ./... && go test ./...`, `cd frontend && bun run lint && bun run test && bun run build` → all pass.
- [ ] **Step 4:** Commit `docs(repo/skills): add grpc-protobuf skill and switch workflow to grpc`.

### Task 7: Manual end-to-end (user)

- [ ] `cd backend && go run ./cmd/server` + `cd frontend && bun dev` → click → number 1–100.
- [ ] Stop Go server → click → error message, page intact.
