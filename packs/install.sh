#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [[ $# -ne 3 ]]; then
  echo "usage: packs/install.sh <pack> <workspace_id> <owner_user_id>" >&2
  exit 64
fi

DB_CONTAINER="$(docker ps --filter 'name=supabase_db_' --format '{{.Names}}' | head -1)"
{ echo 'begin;'; cat "$1/seed.sql"; echo 'commit;'; } | docker exec -i "$DB_CONTAINER" psql -U postgres -q -o /dev/null -v ON_ERROR_STOP=1 -v workspace_id="$2" -v owner_id="$3"
