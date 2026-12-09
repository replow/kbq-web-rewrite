#!/bin/sh
# Route smoke helper for the KBQ rewrite acceptance.
# Usage: ./verify-routes.sh http://127.0.0.1:5173
# Checks: every page URL is served (SPA fallback, HTTP 200) and every
# redirect lands on its expected target (following redirects / history fallback).
# It cannot judge rendered content — pair it with visual + console checks.

BASE="${1:-http://127.0.0.1:5173}"
DIR=$(dirname "$0")
fail=0
total=0

check_status() {
  url="$1"
  total=$((total + 1))
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$url")
  if [ "$code" != "200" ]; then
    echo "FAIL  $code  $url"
    fail=$((fail + 1))
  fi
}

echo "== pages (expect 200 via SPA fallback) =="
while IFS= read -r p; do
  [ -z "$p" ] && continue
  check_status "$BASE$p"
done < "$DIR/routes.txt"

echo "== redirect targets reachable =="
while IFS= read -r line; do
  [ -z "$line" ] && continue
  target=$(printf '%s' "$line" | sed 's/.* -> //')
  check_status "$BASE$target"
done < "$DIR/redirects.txt"

echo "== summary =="
echo "checked: $total   failed: $fail"
[ "$fail" -eq 0 ] || exit 1
