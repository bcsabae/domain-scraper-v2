#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh

if [[ $# -lt 2 ]]; then
  echo "usage: scripts/create-worker.sh <workspace_id> <worker_email>   (the password is asked for)" >&2
  exit 64
fi
WORKSPACE_ID="$1"
EMAIL="$2"
PASSWORD="$(ask_password "$EMAIL")"
USER_ID="$(create_login "$EMAIL" "$PASSWORD")"

docker exec -i "$(db_container)" psql -U postgres -tA -q -v ON_ERROR_STOP=1 -v workspace_id="$WORKSPACE_ID" -v user_id="$USER_ID" <<'SQL'
insert into core.members (workspace_id, user_id, role) values (:'workspace_id', :'user_id', 'worker');
SQL

echo "worker user:  $USER_ID ($EMAIL)"
echo "workspace:    $WORKSPACE_ID"
echo "Give the worker WORKER_EMAIL=$EMAIL, its password, and WORKSPACE_ID=$WORKSPACE_ID."
