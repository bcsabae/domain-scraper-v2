#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh

DB_CONTAINER="$(db_container)"
FUNCTIONS_URL=http://127.0.0.1:54321/functions/v1
OWNER_EMAIL=functions-owner@example.test
SERVE_LOG="$(mktemp)"
MOCK_TOKEN_PORT=54399
OWNER_ID="$(uuidgen | tr 'A-Z' 'a-z')"
WORKSPACE_ID="$(uuidgen | tr 'A-Z' 'a-z')"
MAIL_ACCOUNT_ID="$(uuidgen | tr 'A-Z' 'a-z')"
INGEST_KEY="$(uuidgen | tr -d '-' | tr 'A-Z' 'a-z')"
ENV_FILE="$(mktemp)"
VARS=(-v owner_id="$OWNER_ID" -v owner_email="$OWNER_EMAIL" -v workspace_id="$WORKSPACE_ID" -v mail_account_id="$MAIL_ACCOUNT_ID" -v ingest_key="$INGEST_KEY")

psql_file() {
  docker exec -i "$DB_CONTAINER" psql -U postgres -tA -q "${VARS[@]}" < "$1"
}

cleanup() {
  psql_file supabase/functions/tests/teardown.sql > /dev/null || true
  [[ -n "${SERVE_PID:-}" ]] && kill "$SERVE_PID" 2> /dev/null || true
  rm -f "$ENV_FILE" "$SERVE_LOG"
}
trap cleanup EXIT

OAUTH_STATE="$(psql_file supabase/functions/tests/setup.sql | tail -1)"
printf 'GOOGLE_TOKEN_URL=http://host.docker.internal:%s/token\nGOOGLE_CLIENT_ID=test-client\nGOOGLE_CLIENT_SECRET=test-secret\nGMAIL_OAUTH_REDIRECT_URI=http://127.0.0.1/callback\n' "$MOCK_TOKEN_PORT" > "$ENV_FILE"
npx supabase functions serve --env-file "$ENV_FILE" > "$SERVE_LOG" 2>&1 &
SERVE_PID=$!
for attempt in $(seq 1 30); do
  [[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{}' "$FUNCTIONS_URL/ingest")" == "403" ]] && break
  if [[ "$attempt" == 30 ]]; then
    cat "$SERVE_LOG" >&2
    exit 1
  fi
  sleep 1
done

FUNCTIONS_URL="$FUNCTIONS_URL" OWNER_EMAIL="$OWNER_EMAIL" DB_CONTAINER="$DB_CONTAINER" INGEST_KEY="$INGEST_KEY" OAUTH_STATE="$OAUTH_STATE" MOCK_TOKEN_PORT="$MOCK_TOKEN_PORT" \
  deno test --allow-net --allow-env --allow-run=docker supabase/functions/tests/
