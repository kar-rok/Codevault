#!/usr/bin/env bash
# One-command audit: brings the isolated stack up, runs the link, mobile and
# Lighthouse checks, always tears the stack down, and exits non-zero if any
# check failed. Reports land in .audit/.
set -uo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
cd "$here/../.."

trap '"$here/stack.sh" down' EXIT
"$here/stack.sh" up || exit 1

fail=0
bun "$here/links.ts" || fail=1
bun "$here/mobile.ts" || fail=1
bun "$here/lighthouse.ts" || fail=1
exit "$fail"
