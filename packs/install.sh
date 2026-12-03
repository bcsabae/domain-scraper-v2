#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh

if [[ $# -ne 3 ]]; then
  echo "usage: packs/install.sh <pack> <workspace_id> <owner_user_id>" >&2
  exit 64
fi

PSQL_VARS=(-o /dev/null -v workspace_id="$2" -v owner_id="$3")
run_sql_in_tx commit "packs/$1/seed.sql"
