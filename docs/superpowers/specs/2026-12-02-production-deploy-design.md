# Production deploy (Vercel frontend ↔ self-hosted gRPC backend) — design

Groundwork for the integrations plan
(`docs/research/integrations-and-deployment.md`). Production goes live first,
then each integration ships through it.

## Intent

Put Codevault in production:
- the Next.js frontend on the Vercel free tier;
- the Go gRPC backend as a Docker image in the engineer's Coolify `prod`
  project, next to Postgres and Redis that Coolify provides;
- Cloudflare in front of the backend.

From then on the dev lifecycle is:
1. issue → PR → merge to `dev`;
2. promote `dev` → `prod`, which deploys both sides and bumps the semver
   (minor for features, patch for fixes);
3. after the final audit, `prod` becomes `1.0.0` and stays there.

## Goals

- **Backend image:** a `backend/Dockerfile`, multi-stage, producing a small runtime image with the static Go binary only.
- **Startup sequence:**
  1. Wait for Postgres (bounded retry; it should already be up).
  2. Apply pending goose migrations from migrations embedded in the binary. On a fresh database that means all of them; later only the new ones (e.g. 8 → 11).
  3. Load the mock seed only on first run (the database had never been migrated). Redeploys never re-seed or wipe data.
  4. Serve gRPC.
- **Health:** the existing gRPC health service plus a Docker `HEALTHCHECK` so Coolify knows when the container is ready.
- **Client authentication:**
  - Every call carries a client id and a secret key in gRPC metadata.
  - The backend stores only key hashes, each mapped to a client name and role. The `frontend` role is the only one in scope; `cms` and `automation` are future.
  - A missing or unknown key gets `UNAUTHENTICATED`. The health check is exempt.
  - Keys come from environment variables; nothing secret is committed.
- **Cloudflare:** the frontend sends a fixed custom User-Agent and header that the engineer's WAF rule checks. The values come from env, so they can rotate without a code change.
- **Frontend on Vercel:**
  - Root directory `frontend/`, production branch `prod`.
  - Env: backend URL, client id, key, WAF header value.
  - The frontend's gRPC transport attaches the metadata to every call. No other code change.
- **Releases (approach A):** a GitHub Action on push to `prod`:
  1. Reads the semantic commit types since the last `v*` tag.
  2. Works out the bump: any `feat` → minor, otherwise patch. A `!` breaking marker is still minor while below 1.0.0.
  3. Creates the tag and a GitHub Release with the commit list.
  - The first release is `v0.1.0`. `1.0.0` is set by hand after the final audit.
- **Deploy guide** `docs/deploy.md`:
  - Coolify app settings (Dockerfile path, env, health check, ports).
  - Cloudflare settings (gRPC on in Network, DNS proxied, the WAF rule).
  - Vercel project settings, and every env var on each side.
  - How a release goes out.

## Non-goals

- Provisioning Postgres or Redis (Coolify applications the engineer provides).
- The Cloudflare and Coolify configuration itself: the engineer applies it from the guide.
- A frontend Dockerfile; Vercel builds Next.js itself.
- Moving the remaining in-memory mocks (sessions, form nonce) off the frontend. They're known to break across Vercel instances until Better Auth and Stripe replace them; noted in the guide.
- Staging environments, blue/green deploys, automatic rollback.

## Anti-goals

- The backend answering an unauthenticated caller (other than the health check).
- Any secret, key or plain key value committed to the repo or written to logs.
- A redeploy re-seeding, truncating or otherwise touching existing data.
- A migration failure leaving the server serving on a half-migrated schema: startup must fail and exit non-zero.
- Changing the local dev flow: `make dev` and `docker-compose.yml` keep working, with auth off unless keys are configured.

## Approaches

- **Versioning:**
  - **A (picked):** an Action on push to `prod` computes the bump from commit types, then tags and releases.
  - **B (rejected):** release-please. It needs an extra standing release PR per release, ceremony the promote flow doesn't need.
  - **C (rejected):** manual tags. Error-prone.
- **Client auth:**
  - **Picked:** metadata keys with hashed storage and roles.
  - **Rejected:** mutual TLS. Client certificates are heavier to run through the Cloudflare proxy, and Vercel's serverless functions make certificate handling awkward.
- **Seeding:**
  - **Picked:** an embedded seed applied by the backend on first run.
  - **Rejected:** a separate one-off job or manual `psql`. That's an extra step the engineer has to remember on the dedi.

## Decided by the engineer

- Backend, Postgres and Redis self-hosted on Coolify (`prod` project); frontend on the Vercel free tier.
- Cloudflare WAF with a custom User-Agent and header; access/auth keys identify clients, with roles.
- Startup: migrate when not first run, inject mock data on first run; Postgres is assumed alive.
- Semver on `prod`: minor/patch increments, `1.0.0` after the final audit.

## Settled after the builder check (my calls)

- **Mock data in prod:** prod holds the mock seed. All data is mock per the database rules; the engineer asked for injection on first run.
- **"First run":** the goose version was 0 before this startup (a fresh schema). It is never "the products table is empty", so deleting products can't trigger a re-seed.
- **Concurrent starts:** migrate and seed run under a Postgres advisory lock, so two containers starting at once can't both seed.
- **The seed file itself:** it keeps its `TRUNCATE` for local `make db-seed`. Prod only runs it on a version-0 database, where it truncates nothing.
- **Key model:**
  - The client id selects the client. The key is compared in constant time against that client's stored SHA-256 hashes.
  - A client may list more than one hash, so a key can rotate without downtime.
  - Roles are recorded now: `frontend` may call every RPC. Per-method permissions come with the first non-frontend client.
- **Auth safety:**
  - Auth is off only when no keys are configured *and* `APP_ENV` isn't `production`.
  - In production, missing keys fail startup.
  - Reflection stays off in production, as it already is.
  - Health is the only open call.
- **Network path:**
  - The container serves plaintext gRPC (h2c) on its port.
  - Coolify's proxy terminates TLS and forwards h2c.
  - Cloudflare proxies to the origin over TLS with gRPC enabled.
  - `DATABASE_URL` and `REDIS_URL` use Coolify's internal hostnames.
  - The guide documents each hop.
- **Releases:**
  - The bump is read from commit titles on `prod` since the last tag; squash merges make that one title per PR.
  - Tags and Releases are pushed with `GITHUB_TOKEN` (`contents: write`). The private repo has no branch protection blocking it.
- **Frontend guard:** in production, a missing `BACKEND_GRPC_URL` (or key) throws at startup instead of silently pointing at localhost.

## Left to the builder

- Metadata header names.
- Env var names and formats, e.g. how client keys and roles are listed.
- Hash choice (SHA-256 of a high-entropy key is enough).
- Retry timings.
- Base images.
- Release notes format.
- Whether the seed runs in one transaction.
