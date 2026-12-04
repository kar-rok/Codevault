# Integrations and deployment — decisions

Recorded 2026-12-02 while moving Codevault from mocks to real services.
Each integration gets its own issue, design and PR, in the order below.

## Services and where each choice came from

| Job | Service | Origin |
|---|---|---|
| Profile pictures, our own banners | Cloudflare R2 | engineer |
| Image downscaling / web formats | sharp | suggested by a friend of the engineer |
| Real game data (covers, descriptions, dates) | IGDB (https://www.igdb.com/api) | found by googling "video game library api" |
| Email (magic links, purchase emails) | Resend | used in the Cerberus project, which the engineer is part of |
| Auth | Better Auth | engineer (earlier TODO) |
| Captcha | Cloudflare Turnstile | engineer |
| Payments | Stripe (test mode) | engineer |

- IGDB fills the seed **once** (import script → `seed.sql`); no runtime calls. Without a CMS, live data makes no sense.
- Email rate limiting (per address and per IP) protects the Resend quota.

## Order

1. R2 + sharp
2. IGDB seed import
3. Resend + email rate limits
4. Better Auth + Turnstile
5. Stripe
6. Deploy

## Deployment plan

- **Frontend:** Vercel free tier.
- **Backend, Postgres, Redis:** one Coolify project, `prod` environment, on the engineer's dedicated server. Next.js on Vercel calls the Go gRPC backend over the internet.
- **Backend access:**
  - Cloudflare WAF rules in front of the backend: a custom User-Agent and a required header.
  - Each client sends an access key plus an auth key in gRPC metadata, so the backend knows who connects. A gRPC interceptor maps keys to clients with roles: `frontend`, later maybe `cms` or `automation`. Only the frontend client is in scope.
  - This also replaces "the backend trusts the frontend's buyer identity" (`TODO(auth)`).
- **Migrations:** goose records the applied version in the database. Every deploy runs `goose up`, which applies only pending migrations (e.g. 8 → 11 after three new ones). On first run (never-migrated database) the backend also loads the mock seed; later deploys never re-seed.
- Remaining in-memory mocks (sessions, form nonce) don't work across serverless instances; Better Auth and Stripe replace them before deploy.

## Known trade-off

The brief asks for a "public URL where the app is deployed on a free-tier service (for example Render or Vercel)".

- **Literal reading:** satisfied. The app's public URL is on the Vercel free tier. The clause doesn't say the backend must live there too.
- **Stricter reading:** a reviewer may expect the whole app on free-tier hosting. Under that reading, self-hosting the backend, Postgres and Redis on Coolify breaks the clause.

The engineer chose this knowingly. Mitigation: the README explains the split, and `docker-compose.yml` still runs the full stack locally.

## Parked: R2 + sharp shape (2026-12-02, decided after the deploy setup)

- **Covers:** the IGDB import downloads each cover once as WebP (IGDB serves `.jpg`, `.png` and `.webp` by extension; presets like `cover_big` 264×374, with `_2x` for retina) and uploads it to R2. No sharp step. This avoids IGDB's 30-day removal of replaced images.
- **Uploads:** avatars and banners go through sharp (downscale, WebP) into R2.
- **Caching:** served via a custom domain with the Cloudflare cache in front, one-year immutable cache; a new image gets a new key.
- **Free tier:** about 150 covers × ~30 KB ≈ 5 MB, against R2's 10 GB storage and 10M reads/month; egress is free.
- **Terms:** IGDB is free for non-commercial use under the Twitch Developer Service Agreement; the copying terms weren't readable.

## Rejected: better-auth-go (2026-12-02)

The engineer found [better-auth-go](https://github.com/eadwinCode/better-auth-go)
by hand and suggested it as a Go-side Better Auth. Rejected:

- No magic link (listed as missing in its own compatibility docs); our login is magic-link only.
- It serves HTTP (`/api/auth`), while the backend is gRPC-only behind Cloudflare and client keys.
- One maintainer, 3 stars, created July 2026: too young for the auth trust it would carry.
- Its Postgres adapter builds its own SQL, breaking the sqlc-only rule.

Picked instead: the official TypeScript Better Auth on Vercel with a custom
database adapter that calls backend RPCs backed by fixed sqlc queries.
