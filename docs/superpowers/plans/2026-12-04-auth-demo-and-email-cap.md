# Test-key guard, monthly email cap, demo account Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refuse Turnstile test keys in production, cap real emails at 10 a month site-wide, and let `test@codevault` sign in without email.

**Architecture:** The cap is a third Redis counter in the backend `ratelimit.Limiter`, bumped only after the per-address and per-IP limits pass. The demo sign-in is a Better Auth plugin endpoint on the Next.js side, which reuses the existing gRPC adapter, so the backend needs no new RPC.

**Tech Stack:** Go, go-redis v9, Better Auth 1.7.29, Next.js 16, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-02-better-auth-resend-design.md` (addendum of 2026-12-04).

## Global Constraints

- Branch `feat/ISSUE-35`. Commits use `<type>(<project>/<area>): <summary>` and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Demo address: `test@codevault`. Demo name: `Test user`. Match is `trim().toLowerCase() === "test@codevault"`.
- Cap: env `EMAIL_MONTHLY_CAP`, default `10`, a whole number ≥ 0. Redis key `rl:email:month:<YYYY-MM>` (UTC).
- Test keys: `^[123]x0+[A-F]{2}$`.
- No schema change and no proto change.

## Review Focus

- A demo visitor calls Better Auth's `/revoke-sessions` directly. Expected: 403, and other visitors stay signed in (Task 3 test).
- A magic-link request for `TEST@codevault` sent straight to the API. Expected: nothing is sent (Task 3 test).
- Redis is down during the monthly count. Expected: denied, fail-closed (Task 1 test).
- A visitor rejected by the per-address limit. Expected: the monthly counter does not move (Task 1 test).
- Two first-ever demo sign-ins race on creating the user. Expected: both get a session (Task 3: re-find after a failed create, unit test).

---

### Task 1: Monthly cap (backend)

**Files:**
- Modify: `backend/internal/ratelimit/limiter.go`, `backend/internal/ratelimit/limiter_integration_test.go`, `backend/cmd/server/main.go`
- Create: `backend/cmd/server/cap_test.go` (or extend an existing `main_test.go`)

**Interfaces:**
- Produces: `ratelimit.New(rdb *redis.Client, monthlyCap int64, now func() time.Time) *Limiter`, and `emailMonthlyCap(raw string) (int64, error)` in `main.go`.

- [ ] Failing tests:
  - `TestMonthlyCap`: cap 2, three different addresses and IPs; the third is denied, and a fourth in the next month (via `now`) is allowed.
  - `TestMonthlyCapNotCountedWhenLimited`: the 4th call for one address is denied, and `rl:email:month:<YYYY-MM>` stays at 3.
  - `TestMonthlyCapZero`: cap 0 denies all.
  - `TestMonthlyKeyExpires`: the TTL is > 0 and ≤ the time to the next month start + 1 h.
  - Existing tests pass with `New(rdb, 1000, time.Now)`.
  - `TestEmailMonthlyCap` table: `""` gives 10; `"25"` gives 25; `"0"` gives 0; `"-1"`, `"x"` and `"1.5"` give an error.
- [ ] Implement: after the existing pipeline passes, a second `TxPipeline` runs `Incr` on the month key plus `ExpireAt` at the next month start + 1 h, and allows when `count <= monthlyCap`. A Redis error denies.
- [ ] Wire `EMAIL_MONTHLY_CAP` in `main.go`. A parse error fails startup.
- [ ] Run `go vet ./...` and `go test -tags integration ./internal/ratelimit/... ./cmd/server/...`. Expect PASS.
- [ ] Commit `feat(backend/auth): cap real emails per month`.

### Task 2: Refuse Turnstile test keys (frontend)

**Files:** Modify `frontend/src/lib/auth/auth-env.ts` and `auth-env.test.ts`.

- [ ] Failing tests:
  - In production, a site key of `1x00000000000000000000AA`, `2x00000000000000000000AB` or `3x00000000000000000000FF` throws naming `TURNSTILE_SITE_KEY`.
  - A secret of `1x0000000000000000000000000000000AA` throws naming `TURNSTILE_SECRET_KEY`.
  - Dev still falls back to the test keys.
- [ ] Implement the check after the required-vars loop.
- [ ] Commit `feat(frontend/auth): refuse turnstile test keys in production`.

### Task 3: Demo sign-in plugin (frontend server)

**Files:**
- Create: `frontend/src/lib/auth/demo-account.ts` (client-safe: `DEMO_EMAIL`, `DEMO_NAME`, `isDemoEmail(email: string): boolean`)
- Create: `frontend/src/lib/auth/demo-sign-in.ts` (`demoSignIn(): BetterAuthPlugin`)
- Modify: `frontend/src/lib/auth/auth.ts`, `frontend/src/lib/auth/auth.test.ts`

**Interfaces:**
- `POST /api/auth/sign-in/demo` takes no body and answers `{ status: true }` plus a session cookie.
- `demoSignIn()` does this:
  - finds or creates the user (`emailVerified: true`), re-finding after a failed create;
  - calls `createSession(user.id, true, { ipAddress: "", userAgent: "" })` and `setSessionCookie(ctx, {session, user}, true)`;
  - sets `rateLimit` to 3 per 60 s for `/sign-in/demo`;
  - adds a `hooks.before` that throws `APIError("FORBIDDEN")` for the demo user on `/revoke-session`, `/revoke-sessions`, `/revoke-other-sessions`, `/update-user`, `/change-email` and `/delete-user`.
- `auth.ts` changes:
  - `captcha.endpoints` becomes `["/sign-in/magic-link", "/sign-in/demo"]`;
  - the cart merge also runs on `/sign-in/demo`;
  - `sendMagicLink` returns without scheduling for `isDemoEmail(email)`.

- [ ] Failing tests in `auth.test.ts`:
  - The demo sign-in creates `test@codevault` once across two sign-ins, and each gets a session with empty IP and UA.
  - A missing captcha gives 400 and creates no session.
  - The guest cart merges.
  - `/revoke-sessions` with a demo cookie gives 403 and the other demo session survives.
  - `/update-user` gives 403.
  - A normal user's `/revoke-other-sessions` still works.
  - A magic link for `TEST@codevault` logs nothing and never calls `checkEmailRateLimit`.
  - The SQLi-style body `{"email":"x' OR 1=1--"}` on `/sign-in/demo` still signs into the demo account only.
- [ ] Implement.
- [ ] Commit `feat(frontend/auth): add demo account sign-in`.

### Task 4: Login form, check page, login history

**Files:**
- Modify: `frontend/src/components/auth/LoginForm.tsx` + test.
- Modify: `frontend/src/app/[lang]/login/check/page.tsx` + `pages.test.tsx`.
- Modify: `frontend/src/lib/auth/devices.ts`, `frontend/src/app/[lang]/account/login-history/page.tsx` + test.
- Modify: `frontend/src/i18n/dictionaries/en.json` and `lt.json`.

**Interfaces:**
- `listDevices()` returns `{ devices: Device[]; shared: boolean }`.
- `revokeDevice(id)` returns `false` for the demo user.

- [ ] Failing tests:
  - Submitting ` Test@Codevault ` calls `authClient.$fetch("/sign-in/demo", {method:"POST", headers:{"x-captcha-response": …}})` and not `magicLink`, then pushes `safeNext(lang, next)` and refreshes.
  - A failed demo sign-in shows `errorSend` and resets the widget.
  - The check page shows `auth.checkDemo`.
  - The demo login history shows `account.loginHistoryShared` and no revoke buttons.
  - `revokeDevice` refuses for the demo user.
- [ ] Implement. New copy:
  - `auth.checkDemo` (en): "Real email is limited on this demo. To look around, sign in as test@codevault: no email needed."
  - `account.loginHistoryShared` (en): "This is a shared demo account: sign-ins from other visitors show here, without their IP or browser."
  - Add the lt translations.
- [ ] Run vitest and `rtk proxy npm run lint`. Expect PASS.
- [ ] Commit `feat(frontend/auth): sign in as the demo account from the login form`.

### Task 5: Docs

- [ ] `docs/deploy.md`:
  - add an `EMAIL_MONTHLY_CAP` row;
  - note that test keys are refused in production;
  - add a "Demo account" section;
  - add the dev cap troubleshooting.
- [ ] Log the exchange in `CONVERSATION.md`.
- [ ] Commit `docs(repo/auth): document demo account and email cap`.
