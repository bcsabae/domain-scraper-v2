#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh

if [[ $# -lt 2 ]]; then
  echo "usage: scripts/create-workspace.sh <owner_email> <workspace_name> [pack]   (the password is asked for)" >&2
  exit 64
fi
EMAIL="$1"
NAME="$2"
PACK="${3:-}"
PASSWORD="$(ask_password "$EMAIL")"
USER_ID="$(create_login "$EMAIL" "$PASSWORD")"

WORKSPACE_ID="$(
  docker exec -i "$(db_container)" psql -U postgres -tA -q -v ON_ERROR_STOP=1 -v name="$NAME" -v user_id="$USER_ID" <<'SQL'
with workspace as (insert into core.workspaces (name) values (:'name') returning id),
     member as (insert into core.members (workspace_id, user_id, role) select id, :'user_id', 'owner' from workspace)
select id from workspace;
SQL
)"

if [[ -n "$PACK" ]]; then
  packs/install.sh "$PACK" "$WORKSPACE_ID" "$USER_ID"
fi

echo "owner user:   $USER_ID ($EMAIL)"
echo "workspace:    $WORKSPACE_ID"
