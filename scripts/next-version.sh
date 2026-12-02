#!/usr/bin/env bash
# Usage: next-version.sh <last-tag-or-empty>  (commit subjects on stdin)
# Prints the next semver (no "v" prefix).
#   no tag          -> 0.1.0
#   breaking (!)    -> minor while major is 0, otherwise major
#   any feat        -> minor
#   otherwise       -> patch
set -euo pipefail

last=${1:-}
if [ -z "$last" ]; then
  echo "0.1.0"
  exit 0
fi

ver=${last#v}
if [[ ! $ver =~ ^([0-9]+)\.([0-9]+)\.([0-9]+)$ ]]; then
  echo "invalid tag: $last" >&2
  exit 1
fi
major=${BASH_REMATCH[1]}
minor=${BASH_REMATCH[2]}
patch=${BASH_REMATCH[3]}

breaking=0
feat=0
while IFS= read -r subject; do
  if [[ $subject =~ ^[a-z]+(\([^\)]*\))?!: ]]; then
    breaking=1
  elif [[ $subject =~ ^feat(\([^\)]*\))?: ]]; then
    feat=1
  fi
done

if [ "$breaking" = 1 ] && [ "$major" -ge 1 ]; then
  echo "$((major + 1)).0.0"
elif [ "$breaking" = 1 ] || [ "$feat" = 1 ]; then
  echo "$major.$((minor + 1)).0"
else
  echo "$major.$minor.$((patch + 1))"
fi
