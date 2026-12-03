db_container() {
  local name
  name="$(docker ps --filter 'name=supabase_db_' --format '{{.Names}}' | head -1)"
  if [[ -z "$name" ]]; then
    echo "No local Supabase database is running; start it with: npx supabase start" >&2
    exit 69
  fi
  echo "$name"
}

run_sql_in_tx() {
  local ending="$1"
  shift
  { echo 'begin;'; cat "$@"; echo "$ending;"; } | docker exec -i "$(db_container)" psql -U postgres -tA -q -v ON_ERROR_STOP=1 ${PSQL_VARS[@]+"${PSQL_VARS[@]}"}
}

status_field() {
  echo "$1" | python3 -c 'import json,sys; print(json.load(sys.stdin)[sys.argv[1]])' "$2"
}

ask_password() {
  local password
  read -r -s -p "Password for $1 (12+ characters): " password
  echo >&2
  echo "$password"
}

create_login() {
  local email="$1" password="$2" status api_url service_key response
  status="$(npx supabase status -o json 2> /dev/null)"
  api_url="$(status_field "$status" API_URL)"
  service_key="$(status_field "$status" SERVICE_ROLE_KEY)"
  response="$(
    PASSWORD="$password" python3 -c 'import json,os,sys; print(json.dumps({"email": sys.argv[1], "password": os.environ["PASSWORD"], "email_confirm": True}))' "$email" \
      | curl -s -w '\n%{http_code}' "$api_url/auth/v1/admin/users" -H "apikey: $service_key" -H "Authorization: Bearer $service_key" -H 'Content-Type: application/json' --data @-
  )"
  if [[ "$(echo "$response" | tail -1)" != "200" ]]; then
    echo "Could not create the login: $(echo "$response" | sed '$d')" >&2
    exit 1
  fi
  echo "$response" | sed '$d' | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])'
}
