# Account panel — design (stream B of #38)

Stream B of the unit in issue #38 (A assets, B account panel, C Stripe +
checkout, D UX pass). All streams land on `feat/ISSUE-38` and ship as one PR.

## Intent

The account panel works for real instead of showing placeholders, for two
kinds of visitor:

- **Real accounts** (magic link, and new: GitHub/Google sign-in). Everything persists.
- **The demo (`test@codevault`).** Each visitor gets a private sandbox: they can edit, top up, redeem, open tickets and turn on 2FA, and see it all take effect. Signing in again starts clean, and no visitor sees another's changes.

Today orders, keys and login history are real. Settings (profile, 2FA, connected apps), balance (wallet, bonus, cashback, redeem, transactions) and tickets are stubs with `TODO`s.

## Goals

- **Profile:**
  - edit the display name;
  - set the avatar (upload action and `Avatar` primitive from stream A).
- **OAuth sign-in:**
  - "Continue with GitHub" and "Continue with Google" on the login form;
  - the Connected apps page lists, links and unlinks providers;
  - it is real OAuth, not faked, and works as soon as the keys are set.
- **2FA:**
  - TOTP through Better Auth's two-factor plugin: enable with a QR code and a confirm code, backup codes, disable;
  - sign-in asks for the code when 2FA is on.
- **Wallet:**
  - a mock-money balance per user, kept as a ledger;
  - the transactions page with filters and CSV export.
- **Redeem codes:** seeded mock codes add balance; each user can redeem each code once.
- **Cashback / bonus:** a percentage of each paid order is credited to the wallet. The Bonus page shows cashback earned; there is no separate pot.
- **Support tickets:**
  - open, list, view the thread, reply and close;
  - an automatic "support" reply arrives so the flow feels alive.
- **Demo sandbox:** every demo sign-in gets its own temporary user, so all of the above works for the demo with the same code as for real accounts.

## Non-goals

- Top-up and "pay with balance". These belong to stream C, which calls the wallet built here.
- Changing the email address and deleting the account. Email change costs emails against the monthly cap; account deletion isn't asked for.
- Answering tickets from a back office.
- 2FA by SMS or email; passkeys.
- OAuth for the demo.

## Anti-goals

- One demo visitor seeing or changing another's data.
- A demo user being reachable by any real sign-in: a magic link, OAuth, or an email change onto it.
- Balance going below zero, or a code being redeemed twice by one user under concurrent requests.
- Money as floats. Amounts are integer cents.
- `_id` leaving the backend. Public ids are text.
- Redeem codes stored in plain text. They are stored as SHA-256 hashes, like session tokens.
- Ticket text rendered as HTML.

## Approaches

How the demo sandbox is stored:

1. **Picked: a fresh temporary user per demo sign-in.**
   - `/sign-in/demo` creates a hidden user that expires with its one-day session, and everything runs on the real tables and code.
   - Signing in again makes a new user. A backend job deletes expired demo users, and the cascades remove their data.
   - Cost: a small schema change. Demo visitors write real rows, which Turnstile and the rate limit keep small. It replaces #36's one-shared-account design.
2. **Rejected: one shared demo user with per-session changes stored on top, in Redis.** Every feature would need a second code path that merges base data with overlays. That is double the code and double the bugs.
3. **Rejected: the state kept in a signed cookie.** The ~4 KB limit can't hold a ledger or a ticket thread, clearing cookies loses the state, and the cookie has to be signed or encrypted.

## Decided by the engineer

- OAuth is real, and it isn't offered to the demo.
- The demo sandbox works per visitor until they sign in again, then resets (approach 1).
- Real accounts get a proper persistent wallet.
- Redeem codes, cashback, 2FA and tickets with mock replies are in. Bonus folds into cashback.

## Schema (needs engineer sign-off): migration 0008

| Change | Columns |
|---|---|
| `users` + | `demo_expires_at timestamptz NULL` (NULL = real user), `two_factor_enabled boolean NOT NULL DEFAULT false` |
| `two_factors` (new, Better Auth plugin) | `id text PK`, `user_id text → users ON DELETE CASCADE`, `secret text NOT NULL`, `backup_codes text NOT NULL` (Better Auth encrypts both), `verified boolean NOT NULL DEFAULT true`, `failed_verification_count integer NOT NULL DEFAULT 0`, `locked_until timestamptz NULL`. The last two are written by the plugin's default account lockout. |
| `wallet_transactions` (new) | `_id uuid PK`, `id text UNIQUE` (public), `user_id text → users ON DELETE CASCADE`, `kind wallet_kind` (`top_up`, `purchase`, `refund`, `cashback`, `redeem`), `amount_cents integer NOT NULL` (signed, ≠ 0), `order_id text NULL` (the order's public id), `created_at timestamptz`; index `(user_id, created_at DESC)` |
| `redeem_codes` (new) | `_id uuid PK`, `code_hash text UNIQUE` (SHA-256 of the upper-cased code), `amount_cents integer NOT NULL CHECK (> 0)`, `expires_at timestamptz NULL` |
| `redeem_code_uses` (new) | `code_id uuid → redeem_codes ON DELETE CASCADE`, `user_id text → users ON DELETE CASCADE`, `redeemed_at`, PK `(code_id, user_id)` |
| `support_tickets` (new) | `_id uuid PK`, `id text UNIQUE`, `user_id text → users ON DELETE CASCADE`, `subject text NOT NULL`, `status ticket_status` (`open`, `answered`, `closed`), `created_at`, `updated_at`; index `(user_id, updated_at DESC)` |
| `ticket_messages` (new) | `_id uuid PK`, `ticket_id uuid → support_tickets ON DELETE CASCADE`, `author ticket_author` (`user`, `support`), `body text NOT NULL`, `created_at` |

- **Redeem codes:**
  - three mock codes, documented in `docs/deploy.md`: `CODEVAULT-5` (€5), `CODEVAULT-10` (€10) and `WELCOME-2026` (€2.50), with no expiry;
  - migration 0008 inserts their hashes itself, because prod is already seeded and is never re-seeded.
- **Migration numbers:** stream B owns 0008; stream C takes 0009.

## My calls

- **Demo user:**
  - `/sign-in/demo` creates a user with email `demo-<random 16 hex>@demo.codevault.invalid` (unique, never mailable), name "Test user", `demo_expires_at = now + 1 day`, matching the session;
  - it starts with a €20.00 wallet credit (`kind = redeem`, no code) and one ticket with a support welcome message;
  - the UI shows its email as `test@codevault`;
  - `SessionUser` gains `demo: boolean`, from `demo_expires_at IS NOT NULL`;
  - signing out of a demo session deletes that demo user at once;
  - a backend job every 15 minutes deletes users whose `demo_expires_at < now()`. Cascades remove their sessions, wallet rows, tickets and 2FA. Their orders' `user_id` becomes NULL (existing `ON DELETE SET NULL`); returning demo-bought keys to stock is stream C's job, so the order's keys are released before the user row is deleted (C exposes the call).
- **Demo guards (replacing #36's list):**
  - the guard now keys on `demo_expires_at`, not the email;
  - forbidden for demo users: `/change-email`, `/link-social`, `/delete-user` (the reset does that), `/change-password`, plus the social sign-in callback, which can't attach to a demo user;
  - session revocation, profile edits and 2FA are allowed: the data is the visitor's own now;
  - the shared login-history notice and the revoke-button suppression from #36 are removed;
  - the magic link still refuses `test@codevault` and the `*.invalid` demo addresses;
  - `isDemoEmail` is extended to match `@demo.codevault.invalid` too. Stream A's `uploadAvatar` already refuses `isDemoEmail`, so demo users can't upload avatars (my call: otherwise their R2 objects would outlive the demo cleanup, which has no R2 access).
- **OAuth:**
  - Better Auth `socialProviders.github` and `.google`, each enabled only when its env pair is set (`GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`), so a missing pair hides its button instead of failing startup;
  - account linking keeps Better Auth's default rule (`account.accountLinking`):
    - a provider links to an existing user automatically when it reports the email as verified (Google and GitHub both do);
    - no `trustedProviders`, so an unverified provider email never links;
  - `account.accountLinking.allowUnlinkingAll: true`: magic-link users have no `accounts` row and their email link always works, so unlinking every provider is safe;
  - Turnstile covers `/sign-in/social` too.
- **Adapter:** the gRPC adapter gains the operations these flows call, each one RPC + one sqlc query, keeping the existing "enumerated, anything else throws" rule:
  - account by provider and account id;
  - update and delete account;
  - the `twoFactor` model's create, find by user, update and delete;
  - the user update writing `two_factor_enabled`; user rows return `twoFactorEnabled` and the demo field;
  - these are the shapes Better Auth 1.7.29 actually sends (checked in `node_modules`), each with its own fixed query:
    - the account lookup is `findMany` on `account` by `providerId` + `accountId`, with `limit: 2` and `join: { user: true }`;
    - two-factor lockout and backup codes use `incrementOne`; the adapter has none, so the factory falls back to `findOne`/`update` with `id + backupCodes` and `id + failedVerificationCount:gte`;
    - `update` on `twoFactor` by `id`.
- **Wallet service:** a new backend `WalletService`, frontend client role only, with the user from the session metadata (never from the request):
  - `GetBalance`;
  - `ListTransactions` (kind filter, cursor pagination, page size 20);
  - `Redeem(code)`.
  - Internal Go functions for stream C, not RPCs on their own: `Credit(ctx, tx, userID, kind, cents, orderID)` and `Debit(ctx, tx, userID, cents, orderID)`.
  - `Debit` locks the user's row (`SELECT … FOR UPDATE` on `users`), checks the sum, then inserts. Insufficient funds give `FAILED_PRECONDITION`.
  - `Redeem`:
    - upper-cases and trims the input, then hashes it;
    - the insert into `redeem_code_uses` with `ON CONFLICT DO NOTHING` decides "already used";
    - an unknown, expired or already-used code gives one generic "code not valid" answer;
    - rate limit: 5 attempts per user per 10 minutes in Redis (`rl:redeem:<userId>`), fail-closed.
- **Cashback:** `CASHBACK_PERCENT` = 2, applied to the paid order total and rounded down to whole cents. Stream C calls `Credit(kind=cashback)` inside the same transaction that settles the order as `fulfilled`. The Cashback page shows the cashback total and its rows; `balance/bonus` redirects to it and leaves the nav.
- **Tickets:** `SupportService` with these RPCs:
  - `ListTickets`, `GetTicket`;
  - `CreateTicket`: subject ≤ 120 chars, body ≤ 4000;
  - `Reply`: body ≤ 4000, which reopens an `answered` ticket;
  - `CloseTicket`.
  - The mock reply: a fixed, friendly support message inserted in the same transaction as the user's message, with `created_at` +1 s. Status becomes `answered`. No background job.
  - Rate limit: 10 ticket writes per user per hour (Redis).
  - Text is rendered as plain text with line breaks preserved.
- **CSV export:** a route handler `/[lang]/account/balance/transactions/export` that streams `date,kind,amount,order` for the signed-in user. Cells starting with `= + - @` are prefixed with `'` (CSV injection).
- **2FA:**
  - Better Auth `twoFactor` plugin, TOTP only, issuer "Codevault";
  - enabling needs the current session only. There is no password, so the plugin's password check is turned off via its option for passwordless setups (the builder confirms the option name in 1.7.29);
  - backup codes are shown once;
  - **Real challenge (decided by the engineer).** Better Auth 1.7.29's plugin only challenges `/sign-in/email`, `/sign-in/username` and `/sign-in/phone-number`, none of which we use. So we add our own after-hooks on `/magic-link/verify` and the OAuth `/callback/:id`. When the new session's user has `twoFactorEnabled`, the hook does what the plugin does on its own paths:
    - delete the fresh session;
    - write the plugin's `2fa-*` verification and the signed two-factor cookie (using the plugin's own helpers and cookie names);
    - redirect to `/[lang]/login/2fa?next=…` (the `next` value sanitised by `next-path.ts`).
  - The plugin's `/two-factor/verify-totp` and `/two-factor/verify-backup-code` finish the sign-in.
  - `SIGN_IN_PATHS` (the guest-cart merge) gains both verify paths.
  - Demo sign-in never challenges: each demo sign-in is a fresh user without 2FA.
- **Pages:** the existing stub routes are reused; no new top-level routes apart from `/[lang]/login/2fa` and the ticket detail page `/[lang]/account/tickets/[id]`.
- **Copy:** `en.json` is the only dictionary; new keys go under `account.*` and `auth.*`.

## Interfaces stream C relies on

- `wallet.Credit(ctx, pgx.Tx, userID string, kind Kind, cents int64, orderID string) error`
- `wallet.Debit(ctx, pgx.Tx, userID string, cents int64, orderID string) error`, which returns `wallet.ErrInsufficientFunds`.
- `wallet.CashbackCents(totalCents int64) int64`
- Stream C provides `orders.ReleaseUserKeys(ctx, tx, userID string) error` for the demo cleanup. Until it exists, B calls a no-op stub with the same signature.

## Left to the builder

- RPC message shapes; the page layouts within the existing account shell.
- The exact Better Auth two-factor and social option names in 1.7.29.
- Test structure, including SQLi tests on every new input: redeem code, ticket subject and body, transaction filters, and the cursor.
