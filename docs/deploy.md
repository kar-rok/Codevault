# Deploy guide

Production layout: the Next.js frontend runs on Vercel. The Go gRPC backend,
Postgres and Redis run on Coolify (`prod` project). Cloudflare sits in front of
the backend.

## Overview

```
Browser -> Vercel (Next.js) --gRPC over TLS--> Cloudflare (proxy, WAF, gRPC on)
        --TLS--> Coolify proxy (Traefik, terminates TLS)
        --h2c--> backend container :50051 --> Postgres, Redis
```

| Hop | Protocol | Setting |
|---|---|---|
| Vercel to Cloudflare | gRPC over HTTPS | `BACKEND_GRPC_URL=https://<api-hostname>` |
| Cloudflare to Coolify | gRPC over TLS, Cloudflare presents a client certificate | Network, gRPC on; Authenticated Origin Pulls |
| Coolify proxy to container | plaintext gRPC (h2c) | proxy scheme `h2c` |
| Container to Postgres/Redis | internal network | Coolify internal hostnames |

Design background: `docs/superpowers/specs/2026-12-02-production-deploy-design.md`.

## 1. Generate a client key

The backend stores only the SHA-256 hash of each key. The frontend sends the
plain key.

```bash
KEY=$(openssl rand -hex 32)
echo "plain key (Vercel BACKEND_CLIENT_KEY): $KEY"
echo "hash (Coolify CLIENT_KEYS): frontend:frontend:$(printf %s "$KEY" | sha256sum | cut -d' ' -f1)"
```

Do not commit either value.

To rotate with no downtime:

1. Generate a new key and hash.
2. Set `CLIENT_KEYS` to two entries with the same name:
   `frontend:frontend:<old-hash>,frontend:frontend:<new-hash>`. Redeploy.
3. Put the new plain key in Vercel `BACKEND_CLIENT_KEY` and redeploy the frontend.
4. Remove the old entry from `CLIENT_KEYS` and redeploy the backend.

## 2. Coolify (backend)

Create an application from this repo with the Dockerfile build pack.

| Setting | Value |
|---|---|
| Branch | `prod` |
| Base directory | `backend` |
| Dockerfile location | `backend/Dockerfile` (or `/Dockerfile` if the base directory is applied first) |
| Port exposed | `50051` |
| Domain | the API hostname, e.g. `https://api.example.com` |
| Health check | the image has a built-in Docker `HEALTHCHECK`; leave Coolify's health check off or let it use the image's |

Exact Coolify UI wording may differ by Coolify version.

### Proxy must forward h2c

The container speaks plaintext gRPC. The Coolify proxy (Traefik) terminates TLS
and must forward HTTP/2 cleartext to the container. Set the Traefik service
scheme to `h2c` for this app, for example with a custom label:

```
traefik.http.services.<service-name>.loadbalancer.server.scheme=h2c
```

Some Coolify versions have a gRPC option on the application instead. Use
whichever your version offers. Without it, gRPC calls fail with protocol errors.

### Environment variables

| Var | Value |
|---|---|
| `APP_ENV` | `production` (already the image default) |
| `GRPC_ADDR` | `:50051` (already the image default) |
| `DATABASE_URL` | `postgres://<user>:<password>@<postgres-internal-host>:5432/<db>?sslmode=disable` |
| `REDIS_URL` | `redis://<redis-internal-host>:6379/0`. Required for sign-in: without it every magic-link request is refused. Redis 7 or newer. |
| `CLIENT_KEYS` | `frontend:frontend:<sha256-hash>` (see step 1). Required in production. |
| `SEED_ON_FIRST_RUN` | default on. Set `false` to skip seeding a fresh database. |
| `MOCK_RESEED_ON_SEED_CHANGE` | default on with `APP_ENV=production`, off otherwise. Wipes and re-seeds the **mock** database when `seed.sql` changes; `false` turns it off. See "Mock re-seed" below. |
| `DB_MAX_CONNS` | optional cap on Postgres connections |
| `EMAIL_MONTHLY_CAP` | real sign-in emails per calendar month (UTC), site-wide. Default `10`. A whole number ≥ 0; anything else fails startup. |
| `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET` | optional: a Twitch developer application, for the IGDB backfill (section 6) |
| `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | optional: the asset bucket the backfill uploads covers to, same values as on Vercel (section 6) |

Use the internal hostnames Coolify shows on the Postgres and Redis resources,
not public addresses.

### Startup behaviour

- First start on a never-migrated database: migrate, then seed the mock data.
- Redeploys: apply pending migrations. If `seed.sql` changed since the
  database was seeded, the mock database is wiped and re-seeded (see "Mock
  re-seed" below); otherwise the data is kept.
- If migration fails, the container exits non-zero.
- If the first seed fails after migration, the database stays migrated but
  unseeded. With mock re-seed on, the next start rebuilds it. With it off,
  recover by dropping the database and redeploying, or by running
  `backend/db/seed/seed.sql` by hand:

```bash
psql "$DATABASE_URL" -f backend/db/seed/seed.sql
```

- Every RPC except the gRPC health check needs a valid client id and key, or it
  returns `UNAUTHENTICATED`.
- After migrate/seed, the IGDB backfill starts in the background when the
  Twitch and R2 variables are all set (section 6). It never delays serving.

### Mock re-seed

> **Mock environment only.** Codevault's "prod" is a demo running on mock
> data (no real customers, money or keys). Wiping it on deploy is acceptable
> **only because of that**. A real production database must never be dropped
> or re-seeded automatically. Anyone reusing this code for a real shop turns
> this off (`MOCK_RESEED_ON_SEED_CHANGE=false`) and removes the feature first.

- **Trigger:** on start, after migrating, the backend compares the SHA-256 of
  the `seed.sql` built into the image with the one stored in `seed_state`
  (migration 0014). If they differ, or no hash is stored, it rebuilds. A
  never-migrated database is just seeded, as above.
- **What it deletes:** everything. It runs `DROP SCHEMA public CASCADE`, then
  migrates from zero and loads the seed, so every account, session, order,
  wallet entry, support ticket and cart is gone, and the rows migrations
  insert (such as the 0008 redeem codes) come back fresh. Product covers
  return to the seed's values until the IGDB backfill (section 6) refills
  them.
- **Log line:** `bootstrap: seed changed, wiping and re-seeding the MOCK
  database (never do this to a real production database)`.
- **First deploy with migration 0014:** no hash is stored yet, so it rebuilds
  once. After that, only a change to `seed.sql` triggers it.
- **Replicas:** it runs under the same advisory lock as migrations, so only
  one replica rebuilds; the others then see the new hash and carry on.
- **Without privilege:** if the database role does not own schema `public`
  (for example on managed Postgres), it logs `bootstrap: mock re-seed
  skipped: role does not own schema public` and starts on the existing data.
- **Failure:** any error after the drop stops the container. The hash is
  written last, so the next start (Coolify restarts it) tries again.
- **Turning it off:** set `MOCK_RESEED_ON_SEED_CHANGE=false`. Unset, it is on
  only with `APP_ENV=production`, so a local backend never wipes the
  developer's database. It also loads the seed when `SEED_ON_FIRST_RUN` is
  `false`.

## 3. Cloudflare

1. DNS: add the API hostname pointing at the Coolify server, with the proxy on
   (orange cloud).
2. Network: turn on **gRPC**.
3. SSL/TLS: use Full (strict) so Cloudflare talks TLS to the Coolify proxy.
4. WAF custom rule on the API hostname. The frontend sends a fixed User-Agent
   and one extra header; block everything else.

   Expression (placeholders, pick your own values):

   ```
   (http.host eq "api.example.com") and (
     http.user_agent ne "<user-agent-value>"
     or not any(http.request.headers["<header-name>"][*] eq "<header-value>")
   )
   ```

   Action: Block.

   Only the WAF is needed here. The health check does not go through
   Cloudflare, so it needs no exemption.

Rotate the WAF values by changing the rule and the Vercel vars together.

### Authenticated Origin Pulls (only Cloudflare may reach the origin)

Without this, anyone who learns the server's IP can skip Cloudflare and its WAF
and talk to the Coolify proxy directly. The client key still rejects them, but
nothing rate-limits or filters them. With Authenticated Origin Pulls, Cloudflare
presents a client certificate on every connection to the origin, and the proxy
refuses any TLS handshake without it.

1. Cloudflare: SSL/TLS → Origin Server → turn on **Authenticated Origin Pulls**.
   Requires Full (strict), set above.
2. On the server, download Cloudflare's origin-pull CA into a directory the
   Coolify proxy can read (Coolify mounts `/data/coolify/proxy` into Traefik;
   the exact path may differ by Coolify version):

   ```
   curl -fsSo /data/coolify/proxy/certs/cloudflare-origin-pull-ca.pem \
     https://developers.cloudflare.com/ssl/static/authenticated_origin_pull_ca.pem
   ```

3. Add a Traefik dynamic config file (Coolify: Servers → Proxy → Dynamic
   Configurations), named e.g. `cloudflare-aop.yaml`:

   ```yaml
   tls:
     options:
       cloudflare-aop:
         minVersion: VersionTLS12
         clientAuth:
           caFiles:
             - /traefik/certs/cloudflare-origin-pull-ca.pem
           clientAuthType: RequireAndVerifyClientCert
   ```

   `/traefik/...` is the path inside the proxy container for the host path in
   step 2; check your proxy's volume mount.

4. Attach the option to the backend's HTTPS router with a custom label on the
   app (router name as Coolify generated it):

   ```
   traefik.http.routers.<https-router-name>.tls.options=cloudflare-aop@file
   ```

   Only this router requires the certificate; other apps on the same proxy are
   unaffected.

5. Verify:
   - Through Cloudflare, the site works (load any catalog page on the Vercel
     deployment).
   - Straight to the origin, the handshake is refused:

     ```
     curl -v --resolve api.example.com:443:<server-ip> https://api.example.com/
     ```

     Expected: a TLS alert such as `certificate required` or
     `handshake failure`, not an HTTP response.

The global Cloudflare certificate is shared by all Cloudflare customers: it
proves the request came through Cloudflare, not through *your* zone. The WAF
rule and the client key cover that gap. For a certificate unique to this zone,
upload your own in Cloudflare (zone-level custom certificate) and point
`caFiles` at its CA instead.

If Cloudflare is ever turned off (grey cloud) for the API hostname, every
request fails at the handshake. Turn the label off first.

## 4. Vercel (frontend)

| Setting | Value |
|---|---|
| Root directory | `frontend` |
| Production branch | `prod` |
| Framework | Next.js (auto) |

Environment variables (Production):

| Var | Value |
|---|---|
| `BACKEND_GRPC_URL` | `https://<api-hostname>`. Required. |
| `BACKEND_CLIENT_ID` | optional, default `frontend` |
| `BACKEND_CLIENT_KEY` | the plain key from step 1. Required. |
| `BACKEND_USER_AGENT` | optional; the value the WAF rule expects, sent as `user-agent` |
| `BACKEND_WAF_HEADER` | optional, `name:value`, e.g. `x-example-edge:abc123` |

In production the frontend throws if `BACKEND_GRPC_URL` or `BACKEND_CLIENT_KEY`
is missing, or if `BACKEND_WAF_HEADER` is not `name:value`.

Sign-in variables (Production, all required):

| Var | Value |
|---|---|
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | the public frontend URL, e.g. `https://www.example.com` |
| `RESEND_API_KEY` | Resend API key with sending access, limited to your domain |
| `EMAIL_FROM` | sender on a Resend-verified domain, e.g. `Codevault <no-reply@example.com>` |
| `TURNSTILE_SITE_KEY` | Cloudflare Turnstile site key (read on the server only) |
| `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile secret key |

In production the frontend refuses to run sign-in if any of these is missing,
or if a Turnstile key is one of Cloudflare's test keys (`1x…`, `2x…`, `3x…`;
real keys start `0x4AAAA`). The check runs on the first request that touches
auth, which is every page, so a misconfigured deploy answers 500 everywhere
and the error log names the variable. In development, with no Resend key the magic link is logged to the
server console, and Turnstile uses Cloudflare's always-pass test keys.

Sign-in providers (Production, optional, in pairs):

| Var | Value |
|---|---|
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | a GitHub OAuth app |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | a Google OAuth client (type Web application) |

A provider is on only when both of its variables are set. With neither pair
set, the login form shows no provider buttons and the Connected apps page says
none are set up; nothing fails. Register these callback URLs with the
provider:

- GitHub: `<BETTER_AUTH_URL>/api/auth/callback/github`
- Google: `<BETTER_AUTH_URL>/api/auth/callback/google` (also add
  `<BETTER_AUTH_URL>` as an authorised JavaScript origin)

A provider sign-in links to an existing account with the same email only when
the provider reports that email as verified. Otherwise the visitor is sent
back to the login page with a message to sign in by email first and connect the
provider from Settings, Connected apps. Users with two-factor authentication on
are asked for their code after a provider sign-in too.

Resend: add and verify the sending domain. Its DNS records must be DNS-only
(grey cloud) in Cloudflare.

Turnstile: Cloudflare dashboard, Turnstile, add a widget. Mode Managed,
hostnames = the production domain.

Sign-in limits (enforced in the backend, backed by Redis):

| Limit | Value |
|---|---|
| Emails per address | 3 per 15 minutes |
| Emails per IP (IPv6 counted per /64) | 10 per hour |
| Emails site-wide | `EMAIL_MONTHLY_CAP` per calendar month (default 10) |

A request over any limit gets the same "check your email" answer and nothing
is sent. Only requests that pass the first two count toward the monthly cap.

Demo sandbox: typing `test@codevault` on the login form signs in at once,
with no email. Turnstile still guards it. Each demo sign-in creates its own
temporary user (`demo-<random>@demo.codevault.invalid`, shown as
`test@codevault`) with €20.00 of mock wallet balance and a welcome support
ticket. The visitor can edit the profile, redeem codes, open tickets, turn on
2FA and revoke sessions; no other visitor sees their changes. Changing the
email, linking a provider, deleting the account and changing a password are
refused. Signing out deletes the user at once; otherwise the backend deletes
it 24 hours after sign-in (a sweep runs every 15 minutes). Deleting a demo user
removes its sessions, wallet rows, tickets and 2FA; its orders are kept with no
owner and their keys are released first.

Redeem codes (mock, seeded by migration 0008; each user can redeem each code
once, case and surrounding spaces ignored):

| Code | Credit |
|---|---|
| `CODEVAULT-5` | €5.00 |
| `CODEVAULT-10` | €10.00 |
| `WELCOME-2026` | €2.50 |

A user gets at most 5 redeem attempts per 10 minutes and 10 ticket writes
(new ticket, reply or close) per hour, counted in Redis. If Redis is down,
redeem and ticket writes answer "unavailable" rather than skip the limit.

Two-factor authentication: Settings, Two-factor authentication shows a QR code
for any TOTP app, then asks for a code to confirm and shows ten backup codes
once. While it is on, every sign-in (magic link or provider) stops at
`/<lang>/login/2fa` until a valid app or backup code is entered. Five wrong
codes end that sign-in attempt; ten failures lock 2FA sign-in for 15 minutes.

The visitor IP comes from Vercel's `x-real-ip` header. Expired sessions and
magic-link records are swept hourly.

Asset variables (Production, all required; R2 setup in section 6):

| Var | Value |
|---|---|
| `ASSET_BASE_URL` | public origin of the asset bucket, e.g. `https://assets.example.com` (a trailing slash is fine) |
| `R2_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` |
| `R2_ACCESS_KEY_ID` | R2 API token access key, scoped to the one bucket |
| `R2_SECRET_ACCESS_KEY` | its secret |
| `R2_BUCKET` | bucket name, e.g. `codevault-assets` |

`ASSET_BASE_URL` is read at build time as well (it is inlined so the
mini-cart and search can build image URLs), so redeploy after changing it.
In production the avatar upload refuses to run if any of these is missing,
and the error log names the variable. In development they default to the
local MinIO (`make assets-up`).

### Stripe (payments and wallet top-ups)

Payment variables (Production, all required):

| Var | Value |
|---|---|
| `STRIPE_SECRET_KEY` | secret key, `sk_test_…` (or a restricted `rk_test_…` key) |
| `STRIPE_PUBLISHABLE_KEY` | publishable key, `pk_test_…` |
| `STRIPE_WEBHOOK_SECRET` | the webhook endpoint's signing secret, `whsec_…` |

This is a demo shop with mock data, so only test-mode keys are accepted: the
frontend refuses `sk_live_`, `pk_live_` and `rk_live_` keys everywhere. In
production a missing variable fails the first payment request, and the error
log names the variable. In development, with no keys the card method falls
back to the mock card form, and `STRIPE_WEBHOOK_SECRET` is optional.
`STRIPE_API_BASE` (development only) points the SDK at another API host, such
as `http://localhost:12111` for stripe-mock in tests.

Dashboard steps (test mode):

1. Settings, Payment methods: enable Cards, PayPal, Apple Pay, Google Pay and
   Revolut Pay. The Payment Element shows whatever is enabled here; the three
   Baltic banks stay mock test banks, since Stripe doesn't offer them.
2. Developers, Webhooks, add an endpoint: URL
   `https://<frontend-host>/api/stripe/webhook`, event
   `payment_intent.succeeded` only. Copy its signing secret into
   `STRIPE_WEBHOOK_SECRET`.
3. Settings, Payment method domains: add the production domain, so Apple Pay
   verifies it (Stripe hosts the domain association file for you).

How a payment settles: the payment page creates the order and a PaymentIntent
for the backend's total, and the browser confirms it. Stripe then redirects to
the complete page and also sends the webhook. Whichever arrives first fulfils
the order; the other sees it done, and the purchase email goes out once. A paid
order whose keys were lost (hold expired, or a newer attempt took them) is
refunded in full through Stripe and marked `paid_unfulfilled`. Wallet top-ups
are credited the same way from the balance page or the webhook.

Local development with real test keys:

```bash
stripe login
stripe listen --forward-to localhost:3000/api/stripe/webhook
```

`stripe listen` prints a `whsec_…` secret; put it in `frontend/.env.local` as
`STRIPE_WEBHOOK_SECRET`. Unit tests don't need keys: they run against
stripe-mock (`docker compose up -d stripe-mock`, port 12111) and sign webhook
payloads with a test-only secret.

Test cards (any future expiry, any CVC):

| Card | Result |
|---|---|
| `4242 4242 4242 4242` | succeeds |
| `4000 0000 0000 0002` | declined |
| `4000 0027 6000 3184` | asks for 3D Secure, then succeeds or fails on the test page |

## 5. Releases

1. Work lands on `dev` through PRs.
2. Open a PR from `dev` to `prod` and merge it. Vercel and Coolify deploy from `prod`.
3. The release Action (`.github/workflows/release.yml`) runs on push to `prod`.
   It reads commit titles since the last `v*` tag. Any `feat` bumps the minor
   version, anything else bumps the patch. A breaking `!` commit bumps the minor
while below 1.0.0 and the major after. The first release is `v0.1.0`.
   It creates the tag and a GitHub Release.

`1.0.0` is cut by hand after the final audit:

```bash
gh release create v1.0.0 --target prod --title v1.0.0 --generate-notes
```

### Upgrading to the account panel (migration 0008)

- Migration 0008 adds `users.demo_expires_at` and `users.two_factor_enabled`,
  and the `two_factors`, `wallet_transactions`, `redeem_codes`,
  `redeem_code_uses`, `support_tickets` and `ticket_messages` tables, and
  inserts the redeem codes above. It only adds; its Down drops all of them.
- The old shared demo user (`test@codevault`, if it exists) is no longer
  signed into. Delete it by hand if you want it gone.
- Deploy the backend and the frontend together: the auth store proto gained
  RPCs and fields the new frontend calls.

### Upgrading from v0.1.0

- Take a database backup before deploying. Migration 0006 clears the owners
  of the old mock orders irreversibly; its Down restores the column, not the
  values.
- Deploy the backend and the frontend together. The orders proto changed, so
  a mismatched pair fails on order calls.
- Do not roll back the backend alone. Roll back both, and restore the backup
  if migration 0006 has run.
- The backend now refuses to start in production (`APP_ENV=production`)
  without `REDIS_URL`. Set it before deploying.

### Upgrading to image keys (migration 0007)

- Migration 0007 renames `products.image_url` and `categories.image_url` to
  `image_key`, and the catalog proto field changes with it. Deploy the
  backend and the frontend together, like the 0006 upgrade.
- It also clears the old `/placeholder/...` paths (they pointed at files that
  never existed), so products show the icon and brands show their names
  until the IGDB backfill fills them (section 6).
- Set the asset variables on Vercel first (section 4); the R2 bucket must exist.
- The catalog cache prefix moved to `catalog:v4:`, so old cached rows are
  never read and expire on their own. No Redis flush is needed.
- Rolling back: 0007's Down renames the columns back; roll back both sides.

### Upgrading to Stripe payments (migration 0009)

- Set the three `STRIPE_*` variables on Vercel and add the webhook endpoint
  before deploying; production payments fail without them.
- Migration 0009 adds the orders' payment intent, email-claim columns and the
  `paid_unfulfilled` status, a `payment_intent_id` on wallet transactions, and
  the `stripe_events` table. It needs 0008 (wallet transactions) first.
- The payment methods changed: `card`, `paypal` and `crypto` are gone, replaced
  by `stripe`, `wallet` and the three test banks. Old orders keep their method
  text. Deploy the backend and frontend together.
- 0009's Down turns `paid_unfulfilled` orders into `declined` before restoring
  the old status check, so that information is lost on rollback.

## 6. Assets: R2 and the IGDB backfill

Images live in one bucket. Postgres stores object keys (`covers/<slug>.webp`,
`avatars/<user-id>/<random>.webp`), and the frontend prefixes them with
`ASSET_BASE_URL`. The backend only writes game covers (the IGDB backfill
below); avatars are uploaded by the frontend.

### R2 bucket

1. Cloudflare dashboard, R2, create a bucket (e.g. `codevault-assets`).
2. Bucket settings, Custom Domains: connect `assets.<your-domain>`. Requests
   through it go through the Cloudflare cache. Objects are written with
   `Cache-Control: public, max-age=31536000, immutable`, so keys are never
   reused: a new avatar gets a new random name, and covers are only replaced by
   the backfill.
3. Keep the `r2.dev` public URL **disabled**: public access goes through the
   custom domain only.
4. R2, Manage API tokens: create a token with Object Read & Write, applied to
   this one bucket only. Its access key and secret are `R2_ACCESS_KEY_ID` and
   `R2_SECRET_ACCESS_KEY`; the S3 endpoint shown with it is `R2_ENDPOINT`.

### Local MinIO

`cd backend && make assets-up` starts MinIO (API `localhost:9100`, console
`localhost:9101`, user and password `minioadmin`) and creates the
public-read bucket `codevault-assets`. The frontend's defaults point at it,
so nothing needs setting in dev. The upstream `minio/minio` images are no
longer published; the compose file uses Bitnami's frozen
`bitnamilegacy/minio` build, which is dev-only.

### IGDB backfill (backend, on every start)

On every start, after migrate/seed, the backend fills covers, summaries,
release dates, publishers and developers for every product in the `games`
category that IGDB hasn't been asked about yet (`products.igdb_checked_at` is
NULL, migration 0013). It runs in the background and never delays serving or
the health check.

Environment, on the backend (Coolify), never committed:

| Var | Value |
|---|---|
| `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET` | a Twitch developer application (IGDB uses Twitch auth) |
| `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | the bucket the covers go to (the same values as on Vercel) |

With any of them unset the backfill is off, with one log line naming the
missing group (`igdb backfill: off (r2 keys missing)`). Dev, CI and the audit
stack run without them.

- A match: the cover is uploaded to `covers/<slug>.webp`, then the product
  gets the cover key and the fields IGDB has, and is marked checked. A cover
  IGDB refuses (4xx) or that isn't WebP is left out; the text is still stored.
- No match: the product is only marked checked and keeps its seed data. It is
  not asked about again.
- A network error, 5xx, 429, token failure or failed upload stops the run.
  The failing game and the rest stay unchecked and are retried on the next
  start; finished games stay done.
- Only one replica backfills at a time (a Postgres advisory lock); the others
  log `igdb backfill: skipped` and carry on.
- Each run logs one line: `igdb backfill: checked N, matched M, unmatched U`,
  or `stopped at <slug>: <stage>: <class>` with the same counts. Logs carry
  slugs and error classes only, never keys, tokens or response bodies.
- It keeps to IGDB's limit of 4 requests a second and asks once per game name.
- To ask IGDB again about a game (for example after fixing its name), clear
  its mark: `UPDATE products SET igdb_checked_at = NULL WHERE slug = '<slug>';`
  then restart the backend.
- The frontend's catalog cache picks up the new data when its entries expire.

## Known limits

- Sessions live in Postgres. Account and guest carts and the form nonce are
  still in memory on the frontend and do not survive across Vercel instances
  until Stripe replaces them.
- Sign-in needs JavaScript (Turnstile).
- Sign-in fails closed: if Redis is unreachable or `REDIS_URL` is unset, no
  magic link is sent.
- The monthly email cap is small on purpose: one visitor solving ten
  Turnstiles from one IP within an hour can use up the default cap of 10.
  After that, magic links stop until the next month; the demo account
  `test@codevault` still works.
- The health check is the only unauthenticated RPC.
- The backend, Postgres and Redis are self-hosted, not on a free tier. See the
  known trade-off in `docs/research/integrations-and-deployment.md`.

## Troubleshooting

- **Frontend can't reach the backend.** Check the spelling of the hostname in
  `BACKEND_GRPC_URL`, the DNS record and the WAF rule before anything else.
  During the first deploy an hour went into debugging a connection that failed
  only because the hostname said `coolvault` instead of `codevault`.
- **Turnstile fails on the sign-in page.** Check the widget's hostnames include
  the production domain, and that `TURNSTILE_SITE_KEY` and
  `TURNSTILE_SECRET_KEY` belong to the same widget.
- **No sign-in email.** Check the Resend domain is verified and `EMAIL_FROM`
  uses it, `REDIS_URL` is set on the backend (Redis 7 or newer), and the rate
  limits above have not been hit, including the monthly cap. In development
  the cap counts too: raise `EMAIL_MONTHLY_CAP` or delete the
  `rl:email:month:*` key in the dev Redis, or sign in as `test@codevault`.
