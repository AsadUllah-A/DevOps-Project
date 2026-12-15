#!/usr/bin/env bash
set -euo pipefail

URL="${1:-http://localhost:8000/api/health}"
INTERVAL="${2:-1}"

echo "Monitoring uptime for $URL (interval=${INTERVAL}s)..."
OK=0
FAIL=0

while true; do
  TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
  CODE=$(curl -s -o /dev/null -w "%{http_code}" --max-time 3 "$URL" || echo "000")
  if [ "$CODE" = "200" ]; then
    OK=$((OK + 1))
  else
    FAIL=$((FAIL + 1))
  fi
  echo "[$TS] status=$CODE ok=$OK fail=$FAIL"
  sleep "$INTERVAL"
done