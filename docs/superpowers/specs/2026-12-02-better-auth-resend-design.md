# Better Auth + Resend + Turnstile — design

Step 3+4 of the integrations plan (`docs/research/integrations-and-deployment.md`),
taken before R2 and IGDB at the engineer's call. They don't depend on each other.

## Intent

Replace the mock auth (`frontend/src/lib/auth/store.ts`: in-memory magic links
and sessions, links logged instead of emailed) with real sign-in:

- Better Auth with the magic-link plugin;
- emails sent through Resend;
- Turnstile on the login form.

Users and sessions live in the backend's Postgres. Today the backend trusts
whatever account the frontend sends (`TODO(auth)` in
`backend/internal/orders/keys.go`). With this change it resolves the account
from the session itself. In-memory sessions also break across Vercel
instances, which this fixes.

## Goals

- **Sign-in:**
  - magic-link sign-in via Better Auth (`/api/auth/*` on the Next.js app);
  - the email is sent by Resend;
  - the response is the same whether or not the address has an account, so the form can't be used to enumerate users.
- **Sign-up:** clicking the first magic link sent to a new address creates the user. Sending it creates nothing.
- **Sessions:**
  - sessions are stored in Postgres;
  - sign-out revokes the session;
  - they survive across Vercel instances.
- **Turnstile:**
  - the login form carries a Turnstile widget;
  - the token is verified server-side before any email is sent.
- **Email rate limits:**
  - limits per address and per client IP, kept in Redis, protect the Resend quota;
  - when a limit is hit the user gets the same "check your email" response, and nothing is sent.
- **Login history:** `/account/login-history` lists the user's sessions (created at, IP, user agent, current marker).
- **Backend identity:**
  - the frontend sends the session token in gRPC metadata, never an account name;
  - the backend looks the session up, and only a valid, unexpired session counts as signed in;
  - `Owner.Account` comes from that lookup.
- **Data:**
  - one new migration with the four Better Auth tables;
  - `orders.account` becomes `orders.user_id`;
  - the seed updated to match, and `make sqlc` re-run.

## Non-goals

- 2FA, social sign-in, an editable profile, passwords. Their stub pages stay, with updated TODOs.
- Admin, organizations, passkeys.
- Moving the form nonce or the checkout mocks (Stripe's job).
- A Go-side auth library. `better-auth-go` was rejected; see the research doc.

## Anti-goals

- Postgres reachable from the internet. Vercel still reaches it only through gRPC behind Cloudflare and the client key.
- A generic query pass-through RPC (a "where" clause or table name sent over gRPC). Every adapter operation maps to a fixed RPC and a fixed sqlc query.
- A session token, magic-link token, Resend key or Turnstile secret in logs or the repo.
- The backend accepting an account name from the frontend.
- An email sent before Turnstile and the rate limits pass.
- Telling a caller whether an address has an account.
- `_id` / internal ids leaking past where the user's own data needs them. Better Auth's text ids are its public user and session ids; serials stay inside.

## Approaches

- **Picked:**
  - the official TypeScript Better Auth on Vercel, with a custom database adapter;
  - each adapter call goes to a dedicated backend RPC backed by fixed sqlc queries;
  - result: one database, the frontend still talks only gRPC, and the backend sees real users.
- **Rejected:**
  - **Postgres exposed to Vercel:** an open database (Vercel has no fixed IPs), and it bypasses Cloudflare and the client keys.
  - **A separate hosted Postgres (Neon):** two databases, and the backend can't see users, so the account stays trusted.
  - **better-auth-go:** no magic link, an HTTP surface, a young single-maintainer project, and its own SQL instead of sqlc.

## Decided by the engineer

- Approach above.
- Scope: magic link, DB sessions, sign-out, Turnstile, Redis email rate limits, login history. 2FA, social and profile stay stubbed.
- Schema (signed off):

| Table | Columns |
|---|---|
| `users` | `id` text PK, `name`, `email` unique, `email_verified` bool, `image`, `created_at`, `updated_at` |
| `sessions` | `id` text PK, `user_id` → users ON DELETE CASCADE, `token` unique, `expires_at`, `ip_address`, `user_agent`, `created_at`, `updated_at` |
| `accounts` | `id` text PK, `user_id` → users ON DELETE CASCADE, `account_id`, `provider_id`, `access_token`, `refresh_token`, `id_token`, `access_token_expires_at`, `refresh_token_expires_at`, `scope`, `password`, `created_at`, `updated_at` |
| `verifications` | `id` text PK, `identifier`, `value`, `expires_at`, `created_at`, `updated_at` |

- `orders.account` (text, the mock username) → `orders.user_id` text → users, nullable (guest checkout). The index moves with it.
- Seed: `test_user` becomes a user row; seeded orders point at it.

## Settled before the builder check (my calls)

- **Token at rest:**
  - the backend stores a SHA-256 of `sessions.token` and hashes any token it receives before looking it up;
  - session rows sent back to the adapter carry the hash, never the raw token;
  - login history and revocation use the session `id` only.
- **Identity metadata:**
  - a new `x-session-token` header, set by the frontend's gRPC interceptor when a session exists;
  - its value is the raw token that `auth.api.getSession` returns, never the signed cookie value;
  - `cookieCache` stays off so revocation is immediate. That costs a second session lookup per request (Better Auth's and the backend's); the lookup is indexed on the token hash.
  - a backend interceptor resolves it into the request context;
  - an invalid or expired token means anonymous, not an error, so guest flows keep working.
- **Auth RPCs:**
  - a new `AuthStoreService` in `proto/`;
  - callable only by the `frontend` client role, which is the only role there is.
- **Resend:**
  - called from the Next.js server (Better Auth's `sendMagicLink` hook);
  - keys come from env (`RESEND_API_KEY`, `EMAIL_FROM`);
  - without a key outside production, the link is logged as it is today. In production a missing key fails startup.
- **Turnstile:**
  - Better Auth's captcha plugin, with `endpoints: ["/sign-in/magic-link"]` (its defaults don't cover magic link) with the Cloudflare provider;
  - env `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY`;
  - Cloudflare's test keys in dev.
- **Rate limits in Redis:**
  - a dedicated `CheckEmailRateLimit` RPC, called from inside `sendMagicLink`, backed by the backend's existing Redis;
  - on a hit it returns quietly and nothing is sent, so the response stays identical (the unused verification row is harmless);
  - limits: 3 per address per 15 min, 10 per IP per hour;
  - fail-closed: if Redis is down, nothing is sent and the response is unchanged;
  - the end user's IP is taken from Vercel's `x-real-ip` (not `x-forwarded-for`, which a client can spoof) and sent as `x-client-ip` metadata. The backend trusts it only from the authenticated `frontend` client.
- **Magic-link TTL:** 5 minutes, as today. The default session lifetime is Better Auth's (7 days).

- **Sign-up happens on click (engineer):**
  - the user row is created only when the magic link is clicked, never when it is sent;
  - an unclicked, expired link leaves no user, so a Turnstile solver can't fill the table;
  - Better Auth 1.7.29's magic-link plugin already does this: `createUser` runs in `/magic-link/verify`;
  - a test pins it: requesting a link for a new address creates no user row;
  - clicking is the consent: for a new address the email says that following the link creates an account and accepts the terms.
- **Guest orders:** not linked to an account on sign-in. The emailed access link still opens them.
- **Routes:**
  - the custom `/api/auth/{magic-link,verify,logout}` routes are replaced by Better Auth's catch-all `[...all]` handler;
  - `next-path.ts` keeps sanitising the `callbackURL`.
- **Adapter:**
  - `createAdapterFactory` with an enumerated list of operations, each mapped to one RPC;
  - any `where` shape not on the list throws.
- **Verifications:** indexed on `identifier` and `expires_at`; expired rows are cleaned up.
- **`orders.user_id`:** `ON DELETE SET NULL`, so orders outlive a deleted user.
- **Proto:**
  - `account` is removed from the orders messages, with its field number reserved;
  - `Owner.Account` becomes `UserID`, and the `...ByAccount` queries become `...ByUser`.
- **`SessionUser`** becomes `{ id, email, name }`.

## Left to the builder

- RPC names and message shapes.
- The exact set of adapter operations Better Auth's magic-link and session flows call (map each to a query).
- The Better Auth version: pin 1.7.x (1.7.29 was checked).
- Email template wording (plain, en/lt per the user's locale if cheap).
- How login history marks the current session.
- Test structure, including SQLi coverage for every new input.

## Addendum (2026-12-04): test-key guard, monthly email cap, demo account

Decided by the engineer after testing:

- **Refuse Turnstile test keys in production.** In production, sign-in refuses to run if either Turnstile key is one of Cloudflare's test keys (`1x…`, `2x…` or `3x…` followed by zeros; real keys start `0x4AAAA`). Like the missing-variable check, it runs on the first request that touches auth (Vercel has no separate startup).
- **Site-wide cap: 10 real emails per calendar month (UTC)**, counted in Redis (`rl:email:month:<YYYY-MM>`, expiring after the month). Over the cap nothing is sent and the response stays the same.
- **Demo account `test@codevault`:** typing it on the login form signs in straight away, with no email. It is one shared mock account.

My calls:

- **Monthly cap:**
  - the value comes from backend env `EMAIL_MONTHLY_CAP`, default `10`; it must be a whole number ≥ 0, otherwise startup fails;
  - it is counted only after the per-address and per-IP limits pass;
  - dev counts too (in the dev Redis): raise it or delete `rl:email:month:*` when testing.
- **Demo sign-in endpoint:**
  - a small Better Auth plugin adds `/sign-in/demo`; it takes no input;
  - Turnstile still guards it, so bots can't mint sessions freely, plus Better Auth's own limiter (3 a minute per IP, per instance);
  - it finds or creates the `test@codevault` user (name "Test user"), creates a session and sets the normal session cookie;
  - the guest cart merges into the demo cart, as on a magic-link sign-in;
  - the login form calls it instead of the magic link only for that exact address (trimmed, case-insensitive).
- **Magic links for the demo address are refused.** A request for `test@codevault` never sends email.
- **Shared-account safety:**
  - demo sessions are stored without IP or user agent, since every visitor sees the shared login history; they last one day;
  - login history has no "sign out this device" for the demo account, and the server refuses it too;
  - Better Auth's own endpoints that would sign others out or change the shared account (`/revoke-session`, `/revoke-sessions`, `/revoke-other-sessions`, `/update-user`, `/change-email`, `/delete-user`, `/change-password`, `/update-session`) answer 403 for the demo account. The check reads the session itself, so a store error refuses instead of letting the call through.
- **Accepted:**
  - one IP can use up the default cap within an hour (10 per IP per hour, cap 10); the demo account still works after that;
  - a demo visitor who opens an older magic link without signing out keeps the demo's "don't remember" cookie, so that session's cookie ends when the browser closes.
- **"Check your email" page:** says real email is limited on this demo and suggests `test@codevault`.
