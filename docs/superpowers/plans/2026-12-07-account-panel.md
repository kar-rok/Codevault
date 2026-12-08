# Account Panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the account panel real: profile, OAuth, 2FA with a real challenge, wallet, redeem codes, cashback, tickets, and a per-visitor demo sandbox.

**Architecture:**
- Each demo sign-in creates a temporary real user (`demo_expires_at`), so every feature runs one code path.
- The backend gains `WalletService`, `SupportService` and new auth adapter RPCs, all fixed sqlc queries.
- Better Auth gains the social providers and the `twoFactor` plugin, plus our own 2FA challenge hooks on magic-link and OAuth sign-ins.

**Tech Stack:** Go, pgx, sqlc, goose, buf/protovalidate, go-redis; Next.js 16, Better Auth 1.7.29, Vitest, Biome, bun.

**Spec:** `docs/superpowers/specs/2026-12-07-account-panel-design.md` (stream C's `docs/superpowers/specs/2026-12-07-stripe-checkout-design.md` defines what C consumes).

## Global Constraints

- **Branch and commits:**
  - work in a worktree on branch `feat/ISSUE-38-b`, branched from `feat/ISSUE-38`;
  - commits use `<type>(<project>/<area>): <summary>` and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Migrations:** stream B owns migration **0008** only. Stream A has 0007 (renaming `image_url` to `image_key`); don't touch catalog files.
- **Shared files:**
  - `en.json` keys go under `account.*` and `auth.*` only;
  - stream A also edits `session.ts` (adding `image`): add `demo` next to it, as a separate line, to ease the merge.
- **Environment:**
  - `export PATH=$HOME/go/bin:$PATH`;
  - use `rtk proxy` for raw output;
  - delete `frontend/.vitest/` before lint;
  - read `frontend/node_modules/next/dist/docs/` before writing Next code, and read `frontend/node_modules/better-auth/dist` for the exact plugin options.
- **Processes and ports:**
  - never kill processes you didn't start, and never `pkill -f`;
  - don't touch 5432, 6379, 3000 or 50051;
  - use 3124 for your Next server and 55432 for your own Postgres.
- **Data and secrets:**
  - no secrets in the repo or the logs;
  - `_id` never leaves the backend;
  - every new input gets a SQLi test (`backend/internal/sqli/`);
  - money is `int64` cents, never floats.
- **Values:**
  - demo email `demo-<16 hex>@demo.codevault.invalid`, name `Test user`, TTL 24 h, starting credit 2000 cents (`kind = redeem`, no code), plus one welcome ticket;
  - cleanup job every 15 min;
  - `CASHBACK_PERCENT = 2`, rounded down;
  - redeem: 5 attempts per user per 10 min (`rl:redeem:<userId>`), fail-closed;
  - tickets: subject ≤ 120, body ≤ 4000, 10 writes per user per hour (`rl:ticket:<userId>`), fail-closed;
  - transactions page size 20;
  - codes `CODEVAULT-5` = 500, `CODEVAULT-10` = 1000, `WELCOME-2026` = 250, stored as hex SHA-256 of the trimmed, upper-cased code.
  - Mock support reply (exact copy): "Thanks for reaching out! This is a demo shop, so no one reads tickets, but your message was received. Any order issue here is test data only."
  - OAuth env: `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`; a provider is enabled only when its pair is set.

## Review Focus

- **Two concurrent `Debit`s that together exceed the balance.** Expected: exactly one succeeds and the balance never goes below 0 (Task 3 test, 2 goroutines).
- **The same redeem code submitted twice concurrently by one user.** Expected: one credit (Task 3 test).
- **A 2FA user opens a magic link.** Expected: no session cookie survives, a redirect to `/login/2fa`, and the session is only created after a valid TOTP code (Task 6 test).
- **The demo cleanup runs while a demo visitor is mid-request.** Expected: their next request is simply signed out, not a 500 (Task 2 test: the expired user is deleted, and a request with the old cookie gets a null session).
- **A ticket body containing `<script>` and CSV text starting with `=HYPERLINK(`.** Expected: rendered as plain text, and exported as `'=HYPERLINK(` (Tasks 4 and 7 tests).

---

### Task 1: Migration 0008 and adapter RPCs

**Files:**
- Create: `backend/db/migrations/0008_account.sql`, `backend/db/queries/{wallet,support}.sql`
- Modify: `backend/db/queries/auth.sql`, `proto/codevault/auth/v1/auth_store_service.proto`, the backend auth store service, `frontend/src/lib/auth/adapter.ts` + test, regenerated code

**Interfaces:**
- Produces:
  - the tables exactly as in the spec's schema table, and the three code hashes inserted by the migration;
  - auth RPCs:
    - `FindAccountsByProvider(provider_id, account_id)`, which returns rows with the user;
    - `UpdateAccount`, `DeleteAccount`;
    - `CreateTwoFactor`, `GetTwoFactorByUser`, `GetTwoFactor(id)`, `UpdateTwoFactor`, `DeleteTwoFactor`;
  - user messages carry `two_factor_enabled` and `demo_expires_at`;
  - the adapter maps exactly these where-shapes: account `findMany` on `providerId` + `accountId` (with the user join, limit 2); twoFactor `findOne` on `userId`, on `id`, on `id + backupCodes` and on `id + failedVerificationCount:gte`; `update` on `id`; anything else throws, as today.

- [ ] Failing adapter tests, one per new where-shape, plus one that an unlisted shape throws.
- [ ] Failing SQLi integration tests for the new auth queries (ids like `x' OR 1=1--`).
- [ ] Implement the migration (up and down), the queries, `make sqlc`, `buf generate`, the RPCs and the adapter.
- [ ] Run `go vet ./...`, `go test -tags integration ./internal/...` and `bun run test`. Expect PASS.
- [ ] Commit `feat(backend/account): add account panel schema and auth adapter rpcs`.

### Task 2: Demo sandbox user

**Files:**
- Modify: `frontend/src/lib/auth/demo-sign-in.ts`, `demo-account.ts`, `session.ts`, `auth.ts`, `devices.ts`, the login-history page and their tests
- Create: `backend/internal/account/cleanup.go` + an integration test; wire it in `backend/cmd/server/main.go`

**Interfaces:**
- Consumes: `orders.ReleaseUserKeys(ctx context.Context, tx pgx.Tx, userID string) error`. Stream C owns it; create a no-op stub at `backend/internal/orders/release.go` with that exact signature and the comment `// Replaced by stream C.`.
- Produces:
  - `isDemoEmail(email)` matches `test@codevault` and `*@demo.codevault.invalid`;
  - `SessionUser.demo: boolean`;
  - display email `test@codevault` when `demo` is set;
  - `account.StartCleanup(ctx, pool, every time.Duration)`.

- [ ] Failing tests:
  - two demo sign-ins create two different users, each with 2000 cents and one ticket;
  - signing out of a demo session deletes its user;
  - the guards return 403 for a demo user on `/change-email`, `/link-social`, `/delete-user` and `/change-password`, and `/revoke-sessions` is now allowed;
  - a magic link for `x@demo.codevault.invalid` sends nothing;
  - cleanup deletes only users with `demo_expires_at < now()` and calls `ReleaseUserKeys` first;
  - a request with the cookie of a deleted demo user gets a null session.
- [ ] Implement:
  - the starting credit and the welcome ticket use B's own queries (Task 3/4), so put the seeding in a backend RPC `ProvisionDemoUser(user_id)` called right after `createUser`;
  - remove #36's shared login-history notice and the revoke suppression;
  - delete the `loginHistoryShared` copy.
- [ ] Run the tests. Expect PASS.
- [ ] Commit `feat(repo/auth): give each demo sign-in its own temporary user`.

### Task 3: Wallet and redeem

**Files:**
- Create: `backend/internal/wallet/{wallet.go,service.go}` + integration tests, `proto/codevault/wallet/v1/wallet_service.proto`
- Modify: the server wiring, the client-role permissions, `frontend/src/lib/grpc/client.ts`

**Interfaces:**
- Produces (C relies on these exact signatures):
  - `wallet.Credit(ctx context.Context, tx pgx.Tx, userID string, kind Kind, cents int64, orderID string) error`;
  - `wallet.Debit(ctx context.Context, tx pgx.Tx, userID string, cents int64, orderID string) error`, which returns `wallet.ErrInsufficientFunds`;
  - `wallet.CashbackCents(totalCents int64) int64`;
  - `Kind` constants `KindTopUp`, `KindPurchase`, `KindRefund`, `KindCashback`, `KindRedeem`;
  - RPCs `GetBalance`, `ListTransactions(kind?, cursor?)` returning items and `next_cursor`, and `Redeem(code)`;
  - all three take the user from session metadata.

- [ ] Failing tests:
  - `CashbackCents(1999)` gives 39 and `CashbackCents(0)` gives 0;
  - concurrent `Debit` of 600 and 600 against a balance of 1000: one returns `ErrInsufficientFunds`, and the final sum is 400;
  - `Credit` with 0 cents is refused;
  - `Redeem(" codevault-5 ")` credits 500 once, and a second call gives the generic `INVALID_ARGUMENT "code not valid"`;
  - concurrent double redeem gives one credit;
  - the 6th attempt within 10 min gives `RESOURCE_EXHAUSTED`;
  - Redis down gives a refusal;
  - SQLi on the code, the kind filter and the cursor;
  - an anonymous call gives `UNAUTHENTICATED`.
- [ ] Implement: `Debit` runs `SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, then the sum, then the insert; the cursor is opaque (base64 of `created_at` + public id).
- [ ] Run the tests. Expect PASS.
- [ ] Commit `feat(backend/wallet): add wallet ledger and redeem codes`.

### Task 4: Support tickets (backend)

**Files:** Create `backend/internal/support/` + tests and `proto/codevault/support/v1/support_service.proto`.

**Interfaces:**
- Produces RPCs:
  - `ListTickets`;
  - `GetTicket(id)` (returns messages);
  - `CreateTicket(subject, body)`;
  - `Reply(id, body)`;
  - `CloseTicket(id)`.
- All are scoped to the session user; another user's id gives `NOT_FOUND`.

- [ ] Failing tests:
  - create gives a status of `answered` and two messages, with the support reply 1 s later and the exact copy;
  - a reply on `answered` adds a user message plus a support reply;
  - a reply on `closed` gives `FAILED_PRECONDITION`;
  - another user's ticket gives `NOT_FOUND`;
  - subject 121 chars and body 4001 chars give `INVALID_ARGUMENT`;
  - the 11th write within the hour gives `RESOURCE_EXHAUSTED`;
  - SQLi on the subject, the body and the id.
- [ ] Implement.
- [ ] Commit `feat(backend/support): add support tickets with a mock reply`.

### Task 5: OAuth sign-in and connected apps

**Files:**
- Modify: `frontend/src/lib/auth/auth.ts`, `auth-env.ts`, `LoginForm.tsx`, `settings/connected-apps/page.tsx` + tests

**Interfaces:**
- Produces: `authEnv` gains `github?: { clientId, clientSecret }` and `google?: {…}`.

- [ ] Failing tests:
  - with no OAuth env, the login form shows no provider buttons;
  - with the GitHub env, it shows "Continue with GitHub";
  - `/sign-in/social` without a captcha gives 400;
  - the connected-apps page lists linked providers and unlinks one;
  - a demo user's `/link-social` gives 403;
  - an OAuth callback (Better Auth test utils, mocked token endpoint) for an email with a verified existing user links to that user;
  - an unverified provider email doesn't link.
- [ ] Implement:
  - `socialProviders` built conditionally;
  - `account.accountLinking.allowUnlinkingAll: true`;
  - add `/sign-in/social` to the captcha endpoints.
- [ ] Commit `feat(frontend/auth): add github and google sign-in`.

### Task 6: 2FA with a real challenge

**Files:**
- Create: `frontend/src/lib/auth/two-factor-challenge.ts` + test, `frontend/src/app/[lang]/login/2fa/page.tsx` + test, `settings/mfa` page components
- Modify: `auth.ts`

**Interfaces:**
- Produces: `twoFactorChallenge()`, Better Auth after-hooks on `/magic-link/verify` and `/callback/:id` that apply the plugin's own challenge (use the plugin's exported helpers and cookie names from `node_modules/better-auth/dist/plugins/two-factor`; don't reimplement the cookie format).

- [ ] Failing tests:
  - enable 2FA (`allowPasswordless`), then a magic-link verify: the response sets no session cookie and redirects to `/en/login/2fa?next=…`;
  - `/two-factor/verify-totp` with a valid code (generated from the stored secret in the test) creates the session and merges the guest cart;
  - a wrong code 5 times locks per the plugin's lockout;
  - a backup code works once;
  - disable 2FA, then a magic link signs straight in;
  - demo sign-in never challenges;
  - the `next` value is sanitised (`//evil.com` becomes the default).
- [ ] Implement:
  - plugin `twoFactor({ issuer: "Codevault", allowPasswordless: true })`;
  - `SIGN_IN_PATHS` gains `/two-factor/verify-totp` and `/two-factor/verify-backup-code`;
  - MFA page: QR code (render the `totpURI` with a small QR library; pick a maintained one and note it), the confirm code, backup codes shown once, and disable.
- [ ] Commit `feat(frontend/auth): add totp two-factor with a sign-in challenge`.

### Task 7: Account pages

**Files:**
- Modify: `account/settings/page.tsx` (name edit, and the avatar slot using stream A's `<Avatar>` and `uploadAvatar`; if A hasn't merged, import from `@/components/ui/Avatar` and `@/lib/assets/avatar` anyway, as the merge resolves them), the `balance/*` pages, `tickets/page.tsx`
- Create: `tickets/[id]/page.tsx`, `balance/transactions/export/route.ts`, `frontend/src/lib/account/{wallet,support}.ts` (gRPC wrappers) + tests

**Interfaces:**
- Consumes: the Task 3 and 4 RPCs, and stream A's `Avatar` and `uploadAvatar(formData)`.

- [ ] Failing tests:
  - the name edit calls `updateUser`;
  - the balance page shows the formatted balance (`€20.00`);
  - redeem shows success and the generic error;
  - transactions filter by kind and paginate;
  - the export streams CSV with a header row, and `=HYPERLINK(…` is exported as `'=HYPERLINK(…`;
  - cashback shows the total and its rows, and `balance/bonus` redirects to `balance/cashback`;
  - ticket list and detail work, a body containing `<script>` renders as text, and reply and close work;
  - signed-out users are redirected to login on every page.
- [ ] Implement; remove the `TODO(balance)`, `TODO(support)` and `TODO(auth)` stubs these pages carried.
- [ ] Run the full frontend tests, lint and build, then the Go integration tests. Expect PASS.
- [ ] Commit `feat(frontend/account): wire profile, wallet, cashback, redeem and tickets`.

### Task 8: Docs

- [ ] `docs/deploy.md`:
  - OAuth env and the callback URLs (`<BETTER_AUTH_URL>/api/auth/callback/github` and `…/google`);
  - the redeem codes;
  - the demo sandbox (replace the shared-account section);
  - migration 0008.
- [ ] Commit `docs(repo/account): document oauth, demo sandbox and redeem codes`.
