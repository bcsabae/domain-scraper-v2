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
