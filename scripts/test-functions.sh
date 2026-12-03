#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

DB_CONTAINER="$(docker ps --filter 'name=supabase_db_' --format '{{.Names}}' | head -1)"
MOCK_TOKEN_PORT=54399
OWNER_ID="$(uuidgen | tr 'A-Z' 'a-z')"
WORKSPACE_ID="$(uuidgen | tr 'A-Z' 'a-z')"
MAIL_ACCOUNT_ID="$(uuidgen | tr 'A-Z' 'a-z')"
INGEST_KEY="$(uuidgen | tr -d '-' | tr 'A-Z' 'a-z')"
ENV_FILE="$(mktemp)"
VARS=(-v owner_id="$OWNER_ID" -v owner_email=functions-owner@example.test -v workspace_id="$WORKSPACE_ID" -v mail_account_id="$MAIL_ACCOUNT_ID" -v ingest_key="$INGEST_KEY")

psql_file() {
  docker exec -i "$DB_CONTAINER" psql -U postgres -tA -q "${VARS[@]}" < "$1"
}

cleanup() {
  psql_file supabase/functions/tests/teardown.sql > /dev/null || true
  [[ -n "${SERVE_PID:-}" ]] && kill "$SERVE_PID" 2> /dev/null || true
  rm -f "$ENV_FILE"
}
trap cleanup EXIT

OAUTH_STATE="$(psql_file supabase/functions/tests/setup.sql | tail -1)"
printf 'GOOGLE_TOKEN_URL=http://host.docker.internal:%s/token\nGOOGLE_CLIENT_ID=test-client\nGOOGLE_CLIENT_SECRET=test-secret\n' "$MOCK_TOKEN_PORT" > "$ENV_FILE"
npx supabase functions serve --env-file "$ENV_FILE" > /dev/null 2>&1 &
SERVE_PID=$!
sleep 3
until [[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{}' http://127.0.0.1:54321/functions/v1/ingest)" == "403" ]]; do sleep 1; done

DB_CONTAINER="$DB_CONTAINER" INGEST_KEY="$INGEST_KEY" OAUTH_STATE="$OAUTH_STATE" MOCK_TOKEN_PORT="$MOCK_TOKEN_PORT" \
  deno test --allow-net --allow-env --allow-run=docker supabase/functions/tests/
