#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ $# -lt 3 ]]; then
  echo "usage: scripts/create-workspace.sh <owner_email> <password> <workspace_name> [pack]" >&2
  exit 64
fi
EMAIL="$1"
PASSWORD="$2"
NAME="$3"
PACK="${4:-}"

STATUS="$(npx supabase status -o json 2> /dev/null)"
API_URL="$(echo "$STATUS" | python3 -c 'import json,sys; print(json.load(sys.stdin)["API_URL"])')"
SERVICE_KEY="$(echo "$STATUS" | python3 -c 'import json,sys; print(json.load(sys.stdin)["SERVICE_ROLE_KEY"])')"
DB_CONTAINER="$(docker ps --filter 'name=supabase_db_' --format '{{.Names}}' | head -1)"

USER_ID="$(
  python3 -c 'import json,sys; print(json.dumps({"email": sys.argv[1], "password": sys.argv[2], "email_confirm": True}))' "$EMAIL" "$PASSWORD" \
    | curl -sf "$API_URL/auth/v1/admin/users" -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" -H 'Content-Type: application/json' --data @- \
    | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])'
)"

WORKSPACE_ID="$(
  docker exec -i "$DB_CONTAINER" psql -U postgres -tA -q -v ON_ERROR_STOP=1 -v name="$NAME" -v user_id="$USER_ID" <<'SQL'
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
