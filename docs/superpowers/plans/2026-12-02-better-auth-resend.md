# Better Auth + Resend + Turnstile Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the mock magic-link auth with Better Auth (magic link, DB sessions, Turnstile, Resend), store users and sessions in the backend Postgres through gRPC, and let the backend resolve the signed-in user itself.

**Architecture:**
- Better Auth runs in Next.js.
- A custom adapter maps each operation it needs to one `AuthStoreService` RPC, backed by fixed sqlc queries.
- The frontend forwards the raw session token (`x-session-token`) and the visitor IP (`x-client-ip`). A backend interceptor resolves the token to a user id in the context, which replaces the trusted `account` field in the orders protos.

**Tech Stack:** Go, gRPC, sqlc, goose, pgx, go-redis; Next.js 16, better-auth 1.7.x, Connect-ES, vitest; Resend; Cloudflare Turnstile.

**Spec:** `docs/superpowers/specs/2026-12-02-better-auth-resend-design.md`

## Global Constraints

- **Schema** exactly as in the spec's table (signed off):
  - `users`, `sessions`, `accounts`, `verifications`, all with text PKs;
  - `orders.account` → `orders.user_id text REFERENCES users(id) ON DELETE SET NULL`, nullable.
- **Data rules:**
  - every schema change = new goose migration + `make sqlc` + seed update, in the same task;
  - queries only through sqlc, no string-built SQL;
  - every new DB-facing input is added to `backend/internal/sqli` and passes `go test -tags integration ./...`.
- **Token storage:**
  - `sessions.token` stores the SHA-256 (hex) of the raw token;
  - returned rows carry the hash, never the raw token;
  - session lookups hash their input first.
- **Rate limits:**
  - 3 magic-link emails per address per 15 min, 10 per IP per hour;
  - fail-closed;
  - a limit hit sends nothing and returns the normal response.
- **Users:**
  - a user row is created only on link click (`/magic-link/verify`), never on send;
  - the magic-link TTL is 300 s;
  - the session lifetime is Better Auth's default.
- **Turnstile:** captcha plugin, provider `cloudflare-turnstile`, `endpoints: ["/sign-in/magic-link"]`.
- **Metadata headers:**
  - `x-session-token` carries the raw token from `auth.api.getSession`, never the cookie value;
  - `x-client-ip` comes from `x-real-ip`;
  - the backend trusts both only from an authenticated `frontend` client (or when auth is off in dev).
- **`cookieCache` off.**
- **Env vars:**
  - `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `RESEND_API_KEY`, `EMAIL_FROM`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`;
  - in production a missing value throws at startup;
  - in dev, with no Resend key the link is logged, and Cloudflare's always-pass test keys are used.
- **Secrets:** no token, key or secret in logs or the repo.
- **Commits:** `<type>(<project>/<area>): <summary>`, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Ports:** use only 3124 and Postgres 55432. Never touch 5432 or 6379, never `pkill -f`.

## Review Focus

1. **An expired or revoked session token is sent to the backend.** The call is treated as anonymous (guest), not `UNAUTHENTICATED`, so the guest checkout still works. Owned by Task 3.
2. **The adapter's transport.** The adapter's own RPCs must not carry `x-session-token`, or session resolution recurses (getSession → adapter → interceptor → getSession). Owned by Task 5.
3. **An unknown address asks for a link and never clicks it.** No `users` row exists afterwards. Owned by Task 6.
4. **Redis down during sign-in.** No email is sent, and the user still sees the "check your email" page. Owned by Tasks 4 and 6.
5. **`callbackURL`.** An off-site or protocol-relative `next` (`//evil.com`) is reduced by `safeNext` to the default path before it reaches Better Auth. Owned by Task 6.

---

### Task 1: Schema, queries, seed

**Files:**
- Create: `backend/db/migrations/0006_auth.sql`
- Create: `backend/db/queries/auth.sql`
- Modify: `backend/db/queries/orders.sql`, `backend/db/seed/seed.sql`
- Regenerate: `backend/internal/db` (`make sqlc`)
- Test: `backend/internal/bootstrap` existing tests, plus a new `backend/internal/db` round-trip test if one exists; otherwise covered in Task 2

**Interfaces:**
- Produces these sqlc queries, used by Task 2:
  - users: `CreateUser`, `GetUserByID`, `GetUserByEmail`, `UpdateUser`;
  - sessions: `CreateSession`, `GetSessionByTokenHash`, `ListSessionsByUser`, `UpdateSession`, `DeleteSessionByID`, `DeleteSessionByTokenHash`, `DeleteSessionsByUser`, `DeleteExpiredSessions`;
  - verifications: `CreateVerification`, `GetVerificationByIdentifier`, `DeleteVerificationByID`, `DeleteVerificationByIdentifier`, `DeleteExpiredVerifications`;
  - accounts: `CreateAccount`, `ListAccountsByUser`.
- Orders queries renamed `...ByAccount` → `...ByUser`, with `account` → `user_id`.

- [ ] **Step 1: Write the migration `0006_auth.sql`.**
  - Up: create the four tables per the spec;
  - indexes on `sessions(user_id)`, `sessions(expires_at)`, `verifications(identifier)`, `verifications(expires_at)` and `accounts(user_id)`;
  - `ALTER TABLE orders RENAME COLUMN account TO user_id`, then the FK, then rename the index to `orders_user_id_created_at_idx`;
  - Down reverses all of this.
- [ ] **Step 2: Write `auth.sql` and update `orders.sql`**, then run `export PATH=$HOME/go/bin:$PATH && cd backend && make sqlc`. Expected: the build is clean (`go build ./...`).
- [ ] **Step 3: Update the seed.**
  - Insert user `id='u-test-user'`, `name='test_user'`, `email='test_user@example.com'`, `email_verified=true`;
  - seeded orders that had `account='test_user'` get `user_id='u-test-user'`;
  - add the new tables to the TRUNCATE.
- [ ] **Step 4: Run the bootstrap integration tests.**
  - Run: `cd backend && go test -tags integration ./internal/bootstrap/...`
  - Expected: PASS (fresh DB migrates and seeds; the new migration on a seeded DB keeps data).
- [ ] **Step 5: Commit**: `feat(backend/db): add auth tables and link orders to users`.

### Task 2: AuthStoreService (proto + backend) and the orders proto change

**Files:**
- Create: `proto/codevault/auth/v1/auth_store_service.proto`
- Modify: `proto/codevault/orders/v1/orders_service.proto`:
  - `Owner.account` and `HoldCart…account = 5`: remove and `reserved`;
  - `ListOrdersRequest.account` and `ListKeysRequest.account`: remove and `reserved 1`.
- Create: `backend/internal/authstore/{store.go,service.go,service_integration_test.go}`
- Modify: `backend/internal/server/server.go` (register), `backend/internal/sqli/sqli_integration_test.go`
- Regenerate: `buf generate` (both `backend/gen` and `frontend/src/gen`)

**Interfaces:**
- **Produces** `codevault.auth.v1.AuthStoreService`, one RPC per adapter operation:
  - users: `CreateUser`, `GetUser{id|email}`, `UpdateUser`;
  - sessions: `CreateSession`, `GetSessionByToken`, `ListSessions{user_id}`, `UpdateSession`, `DeleteSession{id|token}`, `DeleteUserSessions{user_id}`;
  - verifications: `CreateVerification`, `GetVerification{identifier}`, `DeleteVerification{id|identifier}`;
  - accounts: `CreateAccount`, `ListAccounts{user_id}`;
  - the plain-data messages `User`, `Session` (token field = the hash), `Verification`, `Account`;
  - timestamps as `google.protobuf.Timestamp`.
- **Token hashing:** `CreateSession`, `GetSessionByToken` and `DeleteSession{token}` hash the token server-side.
- **Ids:** created by the caller (Better Auth generates them) and validated with `^[A-Za-z0-9_-]{1,64}$`.
- **Emails:** validated as email, at most 254 characters.
- Every RPC requires a client with role `frontend` (or auth off in dev).

- [ ] **Step 1: Write the proto files**, then `buf lint` and `buf generate`.
  - Expected: lint passes.
  - Expected: `buf breaking` flags only the removed `account` fields. **Ruling:** allowed (pre-1.0, both sides change together); the commit carries `!`.
- [ ] **Step 2: Write the failing integration tests in `service_integration_test.go`.**
  - `TestSessionTokenStoredHashed`: CreateSession with token `"raw-token"`; the DB row's `token` = `sha256hex("raw-token")`; `GetSessionByToken("raw-token")` returns it, and its `token` field ≠ `"raw-token"`.
  - `TestGetSessionByUnknownTokenNotFound`: returns `NotFound`.
  - `TestDeleteUserCascadesSessions`.
  - `TestVerificationRoundTrip`: create, get by identifier, delete.
  - `TestCreateUserDuplicateEmail`: returns `AlreadyExists`.
- [ ] **Step 3: Implement `authstore`** with thin handlers over sqlc. Map `pgx.ErrNoRows` → `NotFound` and unique violations → `AlreadyExists`.
- [ ] **Step 4: Add the SQLi cases** for every string input (id, email, token, identifier, name, user_agent, ip_address) to `backend/internal/sqli`.
  - Run: `go test -tags integration ./...`
  - Expected: PASS.
- [ ] **Step 5: Commit**: `feat(backend/auth)!: add auth store service and drop trusted account field`.

### Task 3: Session interceptor and orders on user ids

**Files:**
- Create: `backend/internal/session/{session.go,session_test.go}`
- Modify: `backend/internal/server/server.go` (chain after clientauth), `backend/internal/orders/{keys.go,service.go,orders.go}`, and their tests

**Interfaces:**
- Produces:
  - `session.HeaderToken = "x-session-token"`, `session.HeaderClientIP = "x-client-ip"`;
  - `session.UserFrom(ctx) (string, bool)`, `session.ClientIPFrom(ctx) (string, bool)`;
  - `session.Unary(lookup Lookup)` and `session.Stream(lookup Lookup)`, where `type Lookup func(ctx context.Context, rawToken string) (userID string, ok bool)`.
- Interceptor behaviour:
  - headers are honoured only when `clientauth.ClientFrom(ctx)` has role `frontend`, or auth is off;
  - a missing, unknown or expired token means no user and no error;
  - the lookup goes through `GetSessionByTokenHash`, which requires `expires_at > now()`.
- `orders.Owner{UserID, OrderID, Token}` replaces `Account`.
- The handlers take `UserID` from `session.UserFrom`.
- `ListOrders`/`ListKeys` with no user return `Unauthenticated`.

- [ ] **Step 1: Write the failing tests in `session_test.go`.**
  - Valid token: the user is in the context.
  - Expired token: no user, the handler still runs.
  - Headers from a non-frontend client: ignored.
  - `x-client-ip` is carried.
- [ ] **Step 2: Implement it.** Run `go test ./internal/session/...`; expected PASS.
- [ ] **Step 3: Move orders to `UserID`.**
  - Update `keys.go` (delete the `TODO(auth)`), `service.go` and the integration tests to seed a user and a session and pass the token in metadata;
  - add `TestListOrdersWithoutSessionUnauthenticated` and `TestGuestCheckoutWithExpiredTokenStillWorks`.
- [ ] **Step 4: Run** `gofmt -l . && go vet ./... && go test -tags integration ./...`. Expected: clean and PASS.
- [ ] **Step 5: Commit**: `feat(backend/orders): resolve buyer from session token`.

### Task 4: Email rate-limit RPC

**Files:**
- Create: `backend/internal/ratelimit/{limiter.go,limiter_integration_test.go}` (uses `internal/testredis`)
- Modify: the auth proto (add `CheckEmailRateLimit`), `backend/internal/authstore/service.go`, `backend/cmd/server/main.go` (pass Redis)

**Interfaces:**
- Produces `rpc CheckEmailRateLimit(CheckEmailRateLimitRequest{string email}) returns (CheckEmailRateLimitResponse{bool allowed})`.
  - The IP comes from `session.ClientIPFrom`; with no IP, only the address limit applies.
- Behaviour:
  - fixed-window `INCR` + `EXPIRE` on the keys `rl:email:<sha256(lower(email))>` (900 s, limit 3) and `rl:ip:<ip>` (3600 s, limit 10);
  - on a Redis error it returns `allowed=false` (fail-closed) and logs without the address.

- [ ] **Step 1: Write the failing tests.**
  - The 4th call for the same address within the window → `allowed=false`.
  - The 11th call from the same IP across different addresses → `allowed=false`.
  - With the Redis client closed → `allowed=false`, no error.
  - The address is case-insensitive.
- [ ] **Step 2: Implement it, then add the email input to the SQLi suite** (it goes to Redis keys only as a hash, but the rule is "every new input").
- [ ] **Step 3: Run** `go test -tags integration ./...`. Expected: PASS.
- [ ] **Step 4: Commit**: `feat(backend/auth): add email rate limit for magic links`.

### Task 5: Frontend Better Auth adapter

**Files:**
- Modify: `frontend/package.json` (add `better-auth@1.7.29` pinned, `resend`)
- Create: `frontend/src/lib/auth/adapter.ts`, `adapter.test.ts`
- Modify: `frontend/src/lib/grpc/client.ts`. Add `authStoreClient()` on a transport with **only** the client headers, plus `ordersClient`/`catalogClient` on a transport that also adds `x-session-token` and `x-client-ip` (Task 7 fills them in).

**Interfaces:**
- Produces `grpcAdapter(client: Client<typeof AuthStoreService>)`, built with `createAdapterFactory` from `better-auth/adapters`.
- Supported shapes (anything else throws `Error("unsupported adapter call: <model>.<op> <fields>")`):
  - `user`: findOne by `id` or `email`, create, update by `id`;
  - `session`: findOne by `token`, findMany by `userId`, create, update by `token` or `id`, delete by `token` or `id`, deleteMany by `userId`;
  - `verification`: findOne or findMany by `identifier`, create, delete by `id`, deleteMany by `identifier`;
  - `account`: findMany by `userId`, create.
  - **This list is the expectation.** Step 1 confirms it.
- `NotFound` maps to `null`.

- [ ] **Step 1: Record the real call shapes.**
  - Write a throwaway vitest that runs `betterAuth({ database: memoryAdapter(...) wrapped by a recorder, plugins: [magicLink] })` through sign-in, verify, getSession, listSessions, revokeSession and signOut, and prints `model.op where-fields`;
  - adjust the supported list to match;
  - ledger any difference as a Ruling, then delete the recorder.
- [ ] **Step 2: Write the failing `adapter.test.ts`** against a fake client.
  - Each supported shape calls the right RPC with the right fields.
  - An unsupported shape (e.g. `user.findMany where name`) throws.
  - `NotFound` → `null`.
  - Dates round-trip through `Timestamp`.
- [ ] **Step 3: Implement it.**
  - Run: `cd frontend && npx vitest run src/lib/auth`
  - Expected: PASS.
- [ ] **Step 4: Commit**: `feat(frontend/auth): add better auth grpc adapter`.

### Task 6: Better Auth server, Resend, Turnstile, routes, login form

**Files:**
- Create: `frontend/src/lib/auth/auth.ts` (the `betterAuth` instance), `auth-env.ts` + test (env guard), `email.ts` + test (Resend / log fallback, en/lt text), `auth-client.ts`
- Create: `frontend/src/app/api/auth/[...all]/route.ts` (`toNextJsHandler`)
- Delete: `frontend/src/app/api/auth/{magic-link,verify,logout}/`, `frontend/src/lib/auth/store.ts` + its test
- Modify: `frontend/src/components/auth/LoginForm.tsx` (Turnstile widget, `authClient.signIn.magicLink` with `callbackURL: safeNext(...)` and the captcha header), `frontend/src/app/[lang]/login/*` tests, `frontend/.env.example`

**Interfaces:**
- **Consumes** `grpcAdapter` (Task 5) and `CheckEmailRateLimit` (Task 4).
- **Produces** `auth` (server) with:
  - `magicLink({ expiresIn: 300, sendMagicLink })`;
  - `captcha({ provider: "cloudflare-turnstile", secretKey, endpoints: ["/sign-in/magic-link"] })`;
  - `nextCookies()`;
  - `session.cookieCache` off;
  - `trustedOrigins` = `[BETTER_AUTH_URL]`.
- **`sendMagicLink({ email, url })`:**
  1. calls `CheckEmailRateLimit`;
  2. if not allowed (or the RPC errors), returns without sending;
  3. otherwise it sends through `email.ts`.

  The email text for an address with no user says that following the link creates an account and accepts the terms.

- [ ] **Step 1: Write the failing tests.**
  - `auth-env.test.ts`: production plus a missing var throws, and names the var.
  - `email.test.ts`: with no key outside production, it logs and does not call Resend; with a key, it calls Resend with `EMAIL_FROM`.
  - An auth flow test against an in-memory fake AuthStore client:
    - (a) `signInMagicLink` for a new address creates **no** user;
    - (b) visiting the verify URL creates the user and a session;
    - (c) a rate-limited call returns `{status:true}` and sends nothing;
    - (d) a rate-limit RPC error behaves like (c);
    - (e) a missing or invalid captcha → 4xx, nothing sent;
    - (f) `next=//evil.com` → callbackURL is the default path.
- [ ] **Step 2: Implement it, replace the routes and update the login form and its tests.**
- [ ] **Step 3: Run** `cd frontend && npm run lint && npx tsc --noEmit && npm test`. Expected: PASS.
- [ ] **Step 4: Commit**: `feat(frontend/auth): sign in with better auth magic links, resend and turnstile`.

### Task 7: Session plumbing, account pages, login history

**Files:**
- Modify: `frontend/src/lib/auth/session.ts`. `getSession()` returns `SessionUser = { id, email, name } | null` via `auth.api.getSession({ headers: await headers() })`, and adds `sessionToken()` (the raw token, request-cached with React `cache`).
- Modify: `frontend/src/lib/grpc/client.ts`. The session transport's interceptor sets `x-session-token` from `sessionToken()` and `x-client-ip` from `x-real-ip`.
- Modify: every `getSession`/`username` caller listed by `grep -rln "getSession\|username" frontend/src`: account pages, `shared.tsx`, AccountMenu, SiteHeader, layout, checkout pages, `actions/pay.ts`, `lib/cart`, `lib/orders/backend.ts`. Stop sending `account`; show `name`. Sign-out uses `authClient.signOut`.
- Modify: `frontend/src/app/[lang]/account/login-history/page.tsx`. List `auth.api.listSessions` (created at, IP, user agent, "this device" when `id` matches the current session id). Revoke a device by session `id` through a server action calling `auth.api.revokeSession`, resolving id → token server-side only.
- Update TODOs on the 2FA, social and profile stub pages to say "Better Auth plugin, not yet enabled".

- [ ] **Step 1: Write the failing tests.**
  - The login-history page renders the sessions, marks the current one, and never renders a token.
  - The orders backend call carries `x-session-token` when signed in and omits it when signed out.
  - The adapter transport never carries it (Review Focus 2).
- [ ] **Step 2: Implement it, and fix the broken account and checkout tests.**
- [ ] **Step 3: Run the full checks.**
  - Run: `cd frontend && npm run lint && npx tsc --noEmit && npm test`, plus `cd backend && go test -tags integration ./...`.
  - Expected: PASS.
- [ ] **Step 4: Manual smoke test** on port 3124 with Postgres on 55432: sign in through the logged link, view orders, check login history, sign out.
- [ ] **Step 5: Commit**: `feat(frontend/account): use better auth sessions across account and checkout`.

### Task 8: Deploy docs and env

**Files:**
- Modify: `docs/deploy.md`:
  - Vercel env table: `BETTER_AUTH_SECRET` (`openssl rand -base64 32`), `BETTER_AUTH_URL`, `RESEND_API_KEY`, `EMAIL_FROM` (a verified Resend domain), `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`;
  - Known limits: drop "sessions in memory";
  - Troubleshooting: Turnstile hostname list.
- Modify: `frontend/.env.example`, `backend/.env.example` (if anything was added).

- [ ] **Step 1: Edit the docs.** Grep the repo for `cv_session`, `lib/auth/store` and `TODO(auth)`; expected: only the intentional stub-page TODOs remain.
- [ ] **Step 2: Commit**: `docs(repo/deploy): document better auth, resend and turnstile env`.
