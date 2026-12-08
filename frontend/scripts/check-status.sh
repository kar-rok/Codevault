#!/usr/bin/env bash
# Checks HTTP status codes of the built app with no backend reachable:
# unknown routes must 404, pages that need catalog data must 500.
# Usage: bun run build && scripts/check-status.sh
set -euo pipefail

PORT="${PORT:-3123}"
# Dummy production env: every required variable set (no real secrets, and no
# Turnstile test keys, which production refuses), backend unreachable.
BACKEND_GRPC_URL="http://127.0.0.1:1" \
	BACKEND_CLIENT_KEY="status-check" \
	BETTER_AUTH_SECRET="status-check-only-not-a-real-secret-0123456789" \
	BETTER_AUTH_URL="http://localhost:$PORT" \
	TURNSTILE_SITE_KEY="0x4AAAAAAAstatus-check" \
	TURNSTILE_SECRET_KEY="0x4AAAAAAAstatus-check-secret" \
	RESEND_API_KEY="re_status_check" \
	EMAIL_FROM="Codevault <no-reply@example.com>" \
	STRIPE_SECRET_KEY="sk_test_status_check" \
	STRIPE_PUBLISHABLE_KEY="pk_test_status_check" \
	STRIPE_WEBHOOK_SECRET="whsec_status_check" \
	PORT="$PORT" bun run start >/dev/null 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT

for _ in $(seq 1 50); do
	curl -s -o /dev/null "http://localhost:$PORT/en/login" && break
	sleep 0.2
done

fail=0
expect() {
	local code
	code=$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$PORT$2")
	if [ "$code" = "$1" ]; then
		echo "ok   $code $2"
	else
		echo "FAIL $code $2 (want $1)"
		fail=1
	fi
}

expect 200 /en/login
expect 200 /en/register
expect 200 /en/login/check
expect 307 /en/account
expect 307 /en/account/orders
expect 307 /en/account/orders/o-abcdefghijkl
expect 307 /en/account/tickets
expect 307 /en/account/settings/mfa
expect 307 /en/account/balance/redeem
expect 404 /en/a/b
expect 404 /en/NOT_A_SLUG
expect 404 /en/elden-ring/extra
expect 500 /en
expect 404 /en/store
expect 404 /en/store/NOT_A_SLUG
expect 404 /en/store/games/extra
expect 500 /en/store/games
expect 500 /en/elden-ring-pc-steam-key-global
expect 200 /en/checkout
expect 307 /en/checkout/payment
expect 307 /en/checkout/complete/x
expect 307 "/en/checkout/provider?order=x"
expect 404 /en/keys/NOT_A_TOKEN
expect 405 /api/stripe/webhook
expect 200 /en/all
expect 200 "/en/all?text=el"
expect 500 "/en/all?text=elden"
exit "$fail"
