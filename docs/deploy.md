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
| Cloudflare to Coolify | gRPC over TLS | Network, gRPC on |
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
| `REDIS_URL` | `redis://<redis-internal-host>:6379/0` |
| `CLIENT_KEYS` | `frontend:frontend:<sha256-hash>` (see step 1). Required in production. |
| `SEED_ON_FIRST_RUN` | default on. Set `false` to skip seeding a fresh database. |
| `DB_MAX_CONNS` | optional cap on Postgres connections |

Use the internal hostnames Coolify shows on the Postgres and Redis resources,
not public addresses.

### Startup behaviour

- First start on a never-migrated database: migrate, then seed the mock data.
- Redeploys: apply only pending migrations. Data is never re-seeded or wiped.
- If migration fails, the container exits non-zero.
- If the seed fails after migration, the database stays migrated but unseeded,
  and the next start will not retry. Recover by dropping the database and
  redeploying, or by running `backend/db/seed/seed.sql` by hand:

```bash
psql "$DATABASE_URL" -f backend/db/seed/seed.sql
```

- Every RPC except the gRPC health check needs a valid client id and key, or it
  returns `UNAUTHENTICATED`.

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

## Known limits

- Sessions and the form nonce are in memory on the frontend. They do not
  survive across Vercel instances until Better Auth and Stripe replace them.
- The health check is the only unauthenticated RPC.
- The backend, Postgres and Redis are self-hosted, not on a free tier. See the
  known trade-off in `docs/research/integrations-and-deployment.md`.
