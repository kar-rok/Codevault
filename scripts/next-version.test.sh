#!/usr/bin/env bash
# Tests for next-version.sh.
set -u
dir=$(cd "$(dirname "$0")" && pwd)
fail=0

check() {
  local want=$1 last=$2 subjects=$3 got
  got=$(printf '%s\n' "$subjects" | bash "$dir/next-version.sh" "$last") || got="error"
  if [ "$got" = "$want" ]; then
    echo "ok   $want <- [$last] $subjects"
  else
    echo "FAIL want $want got $got <- [$last] $subjects"
    fail=1
  fi
}

check 0.1.0 "" "fix(a/b): x"
check 0.1.0 "" "feat(a/b)!: x"
check 0.1.1 v0.1.0 "fix(a/b): x"
check 0.2.0 v0.1.0 "feat(a/b): x"
check 0.2.0 v0.1.0 "feat(a/b)!: x"
check 2.0.0 v1.0.0 "feat(a/b)!: x"
check 1.3.0 v1.2.5 $'fix(a/b): y\nfeat(a/b): x'
check 1.2.4 v1.2.3 "docs(a/b): x"
check 0.1.1 v0.1.0 $'Merge pull request #1 from x/y\ndocs(a/b): x'

exit "$fail"
