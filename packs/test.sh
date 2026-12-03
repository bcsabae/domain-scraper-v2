#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh

PSQL_VARS=()
status=0
for pack in packs/*/; do
  echo "== $pack"
  if ! output="$(run_sql_in_tx rollback supabase/tests/_helpers.psql "$pack/tests/setup.sql" "$pack/seed.sql" "$pack/tests/checks.sql" 2>&1)" \
     || ! echo "$output" | grep -q '^ok' \
     || echo "$output" | grep -qE '^not ok|Looks like'; then
    status=1
    echo "$output"
  else
    echo "$output" | grep -E '^ok'
  fi
done
exit "$status"
