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
read -r -s -p "Password for $EMAIL (12+ characters): " PASSWORD
echo

STATUS="$(npx supabase status -o json 2> /dev/null)"
API_URL="$(echo "$STATUS" | python3 -c 'import json,sys; print(json.load(sys.stdin)["API_URL"])')"
SERVICE_KEY="$(echo "$STATUS" | python3 -c 'import json,sys; print(json.load(sys.stdin)["SERVICE_ROLE_KEY"])')"
DB_CONTAINER="$(db_container)"

RESPONSE="$(
  PASSWORD="$PASSWORD" python3 -c 'import json,os,sys; print(json.dumps({"email": sys.argv[1], "password": os.environ["PASSWORD"], "email_confirm": True}))' "$EMAIL" \
    | curl -s -w '\n%{http_code}' "$API_URL/auth/v1/admin/users" -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" -H 'Content-Type: application/json' --data @-
)"
if [[ "$(echo "$RESPONSE" | tail -1)" != "200" ]]; then
  echo "Could not create the login: $(echo "$RESPONSE" | sed '$d')" >&2
  exit 1
fi
USER_ID="$(echo "$RESPONSE" | sed '$d' | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')"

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
