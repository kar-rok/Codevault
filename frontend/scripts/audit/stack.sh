#!/usr/bin/env bash
# Isolated audit stack: Postgres 55432 and Redis 56379 (compose project
# cv-audit), the Go backend on 50151 and a production Next build on 3130.
# Never touches the dev stack's ports (3000, 5432, 6379, 50051).
# Usage: scripts/audit/stack.sh up|down   (AUDIT_SKIP_BUILD=1 reuses .next)
# Every value below is fake; keep in step with env.ts.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
frontend="$(cd "$here/../.." && pwd)"
backend="$(cd "$frontend/../backend" && pwd)"
out="$frontend/.audit"
pids="$out/pids"
compose=(docker compose -p cv-audit -f "$here/compose.yml")

NEXT_PORT=3130
GRPC_PORT=50151
CLIENT_KEY="audit-client-key-not-a-secret"
AUTH_SECRET="audit-only-not-a-real-secret-0123456789abcdef"

frontend_env() {
	export BACKEND_GRPC_URL="http://localhost:$GRPC_PORT"
	export BACKEND_CLIENT_KEY="$CLIENT_KEY"
	export BETTER_AUTH_SECRET="$AUTH_SECRET"
	export BETTER_AUTH_URL="http://localhost:$NEXT_PORT"
	export TURNSTILE_SITE_KEY="0x4AAAAAAAaudit-only"
	export TURNSTILE_SECRET_KEY="0x4AAAAAAAaudit-only-secret"
	export RESEND_API_KEY="re_audit_only"
	export EMAIL_FROM="Codevault <no-reply@example.com>"
	export STRIPE_SECRET_KEY="sk_test_audit_only"
	export STRIPE_PUBLISHABLE_KEY="pk_test_audit_only"
	export STRIPE_WEBHOOK_SECRET="whsec_audit_only"
	# Nothing listens here: seeded covers have no image keys and render as
	# text tiles, and no request may reach the dev MinIO.
	export ASSET_BASE_URL="http://127.0.0.1:9/audit-assets"
	export R2_ENDPOINT="http://127.0.0.1:9"
	export R2_ACCESS_KEY_ID="audit-only"
	export R2_SECRET_ACCESS_KEY="audit-only"
	export R2_BUCKET="audit-assets"
	export VIEWER_COUNTRY="LT"
}

wait_for() {
	local url="$1"
	for _ in $(seq 1 120); do
		curl -s -o /dev/null "$url" && return 0
		sleep 0.5
	done
	echo "timed out waiting for $url" >&2
	return 1
}

# setsid makes each child a process-group leader, so down can stop the group
# (next start forks workers) without touching anything else.
start_bg() {
	local log="$1"
	shift
	setsid "$@" >"$log" 2>&1 &
	echo $! >>"$pids"
}

up() {
	mkdir -p "$out"
	: >"$pids"
	"${compose[@]}" up -d --wait

	(cd "$backend" && go build -o "$out/server" ./cmd/server)
	local hash
	hash="$(printf '%s' "$CLIENT_KEY" | sha256sum | cut -d' ' -f1)"
	# Blank Twitch keys keep the IGDB backfill off: no request may reach Twitch or IGDB.
	# APP_ENV=production would turn the mock re-seed on; the audit never wipes.
	DATABASE_URL="postgres://codevault:codevault@localhost:55432/codevault?sslmode=disable" \
		REDIS_URL="redis://localhost:56379/0" \
		GRPC_ADDR=":$GRPC_PORT" \
		APP_ENV=production \
		CLIENT_KEYS="frontend:frontend:$hash" \
		TWITCH_CLIENT_ID= TWITCH_CLIENT_SECRET= \
		MOCK_RESEED_ON_SEED_CHANGE=false \
		start_bg "$out/backend.log" "$out/server"

	frontend_env
	cd "$frontend"
	if [ "${AUDIT_SKIP_BUILD:-}" != "1" ]; then
		bun run build >"$out/build.log" 2>&1 || {
			tail -40 "$out/build.log" >&2
			return 1
		}
	fi
	start_bg "$out/next.log" node_modules/.bin/next start -p "$NEXT_PORT"
	wait_for "http://localhost:$NEXT_PORT/en/login"
	wait_for "http://localhost:$NEXT_PORT/en"
	echo "audit stack up on http://localhost:$NEXT_PORT"
}

down() {
	if [ -f "$pids" ]; then
		while read -r pid; do
			[ -n "$pid" ] && kill -- "-$pid" 2>/dev/null || true
		done <"$pids"
		rm -f "$pids"
	fi
	"${compose[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
	echo "audit stack down"
}

case "${1:-}" in
up) up ;;
down) down ;;
*)
	echo "usage: $0 up|down" >&2
	exit 2
	;;
esac
