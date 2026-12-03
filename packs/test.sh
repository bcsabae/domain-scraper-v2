#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

DB_CONTAINER="$(docker ps --filter 'name=supabase_db_' --format '{{.Names}}' | head -1)"
status=0
for pack in packs/*/; do
  output="$(
    { echo 'begin;'; cat supabase/tests/_helpers.psql "$pack/tests/setup.sql" "$pack/seed.sql" "$pack/tests/checks.sql"; echo 'rollback;'; } \
      | docker exec -i "$DB_CONTAINER" psql -U postgres -tA -q -v ON_ERROR_STOP=1 2>&1
  )" || status=1
  echo "== $pack"
  echo "$output" | grep -E '^(ok|not ok|#)' || true
  if echo "$output" | grep -qE '^not ok|Looks like|ERROR'; then
    status=1
    echo "$output" | grep -E 'ERROR' || true
  fi
done
exit "$status"
