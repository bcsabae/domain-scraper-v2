create table core.field_definitions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  campaign_id uuid,
  entity text not null check (private.is_entity(entity)),
  key core.field_key not null,
  label text not null check (btrim(label) <> ''),
  type text not null check (type = any (private.field_types())),
  options jsonb not null default '{}' check (jsonb_typeof(options) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique nulls not distinct (workspace_id, campaign_id, entity, key),
  check (
    type <> 'select'
    or (jsonb_typeof(options -> 'choices') = 'array' and jsonb_array_length(options -> 'choices') > 0)
  )
);

create unique index field_definitions_entity_key on core.field_definitions (workspace_id, entity, key)
  where entity <> 'enrollment';

create table core.enrichers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  kind text not null check (kind in ('ai_prompt', 'registry', 'maps')),
  name text not null check (btrim(name) <> ''),
  config jsonb not null check (jsonb_typeof(config) = 'object' and jsonb_typeof(config -> 'provider') = 'string'),
  writes text[] not null default '{}',
  condition jsonb,
  refresh_after interval check (refresh_after > interval '0'),
  "trigger" text not null default 'manual' check ("trigger" in ('on_create', 'after_crawl', 'manual', 'schedule')),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, name)
);

create function private.scrape_profile_config_schema()
returns json
language sql
immutable
set search_path = ''
as $$
  select '{
    "type": "object",
    "additionalProperties": false,
    "properties": {
      "crawl": {
        "type": "object",
        "properties": {
          "max_depth": {"type": "integer", "minimum": 0},
          "max_pages": {"type": "integer", "minimum": 1},
          "request_timeout": {"type": "number", "exclusiveMinimum": 0},
          "run_deadline_seconds": {"type": "integer", "minimum": 1},
          "user_agent": {"type": "string"},
          "follow_subdomains": {"type": "boolean"},
          "strip_query_strings": {"type": "boolean"},
          "fetch_strategy": {"enum": ["auto", "httpx", "playwright"]},
          "playwright_browser": {"enum": ["chromium"]},
          "stealth_mode": {"type": "boolean"},
          "page_load_wait": {"enum": ["commit", "domcontentloaded", "load", "networkidle"]},
          "request_delay_ms": {"type": "array", "items": {"type": "integer", "minimum": 0}, "minItems": 2, "maxItems": 2},
          "max_visits_per_path": {"type": "integer", "minimum": 1},
          "preferred_budget": {"type": "integer", "minimum": 0},
          "load_iframes": {"type": "boolean"},
          "exclude_patterns": {"type": "array", "items": {"type": "string"}},
          "preferred_paths": {"type": "array", "items": {"type": "string"}},
          "skip_extensions": {"type": "array", "items": {"type": "string"}},
          "screenshots": {"type": "array", "items": {"type": "string", "pattern": "^[A-Za-z0-9_-]+$"}}
        },
        "additionalProperties": false
      },
      "contacts": {
        "type": "object",
        "properties": {
          "excluded_domains": {"type": "array", "items": {"type": "string"}},
          "generic_prefixes": {"type": "array", "items": {"type": "string"}}
        },
        "additionalProperties": false
      },
      "page_classification": {
        "type": "object",
        "properties": {
          "rules": {
            "type": "array",
            "items": {
              "type": "object",
              "required": ["pattern", "type"],
              "properties": {"pattern": {"type": "string"}, "type": {"type": "string"}},
              "additionalProperties": false
            }
          },
          "title_keywords": {"type": "object", "additionalProperties": {"type": "array", "items": {"type": "string"}}},
          "default_type": {"type": "string"},
          "home_paths": {"type": "array", "items": {"type": "string"}}
        },
        "additionalProperties": false
      },
      "checks": {"type": "object", "additionalProperties": {"type": "boolean"}},
      "facts": {"type": "object", "additionalProperties": {"type": "string", "minLength": 1}}
    }
  }'::json
$$;

create table core.scrape_profiles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  is_default boolean not null default false,
  config jsonb not null default '{}' check (extensions.jsonb_matches_schema(private.scrape_profile_config_schema(), config)),
  secret_refs jsonb not null default '{}' check (jsonb_typeof(secret_refs) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, name)
);

create unique index scrape_profiles_one_default on core.scrape_profiles (workspace_id) where is_default;

create function private.require_one_default_scrape_profile()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_workspace_id uuid := coalesce(new.workspace_id, old.workspace_id);
begin
  if exists (select 1 from core.scrape_profiles where workspace_id = v_workspace_id)
     and not exists (select 1 from core.scrape_profiles where workspace_id = v_workspace_id and is_default) then
    perform private.invalid('default_scrape_profile_required');
  end if;
  return null;
end;
$$;

create constraint trigger one_default_scrape_profile
  after insert or update or delete on core.scrape_profiles
  deferrable initially deferred
  for each row execute function private.require_one_default_scrape_profile();

create function private.is_signal_value(p_kind text, p_value jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'contains_any' then
      jsonb_typeof(p_value) = 'array'
      and jsonb_array_length(p_value) > 0
      and not jsonb_path_exists(p_value, '$[*] ? (@.type() != "string" || @ == "")')
    when 'contains' then jsonb_typeof(p_value) = 'string' and p_value <> '""'
    when 'pattern' then jsonb_typeof(p_value) = 'string' and p_value <> '""'
    else false
  end
$$;

create table core.signals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  field_definition_id uuid not null,
  kind text not null check (kind in ('contains', 'contains_any', 'pattern')),
  value jsonb not null,
  target text not null default 'text' check (target = any (private.signal_targets())),
  fails_run boolean not null default false,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, name),
  unique (workspace_id, field_definition_id),
  foreign key (workspace_id, field_definition_id) references core.field_definitions (workspace_id, id),
  check (private.is_signal_value(kind, value))
);

create table core.jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  kind text not null check (kind in ('crawl', 'backfill', 'enrich', 'registry', 'send', 'sync', 'webhook', 'purge')),
  enricher_id uuid,
  scrape_profile_id uuid,
  company_id uuid,
  presence_id uuid,
  payload jsonb not null default '{}' check (jsonb_typeof(payload) = 'object'),
  result jsonb,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'cancelled', 'dead')),
  priority integer not null default 0,
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 5 check (max_attempts >= 1),
  run_after timestamptz not null default now(),
  locked_by text,
  locked_until timestamptz,
  idempotency_key text check (btrim(idempotency_key) <> ''),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, enricher_id) references core.enrichers (workspace_id, id) on delete set null (enricher_id),
  foreign key (workspace_id, scrape_profile_id) references core.scrape_profiles (workspace_id, id) on delete set null (scrape_profile_id),
  foreign key (workspace_id, company_id) references core.companies (workspace_id, id) on delete set null (company_id),
  foreign key (workspace_id, presence_id) references core.presences (workspace_id, id) on delete set null (presence_id),
  check ((status = 'running') = (locked_by is not null and locked_until is not null))
);

create unique index jobs_idempotency_key on core.jobs (workspace_id, idempotency_key)
  where status in ('queued', 'running');
create index jobs_claimable_idx on core.jobs (workspace_id, kind, priority desc, run_after) where status = 'queued';
create index jobs_lease_idx on core.jobs (locked_until) where status = 'running';
create index jobs_company_idx on core.jobs (workspace_id, company_id);

create table core.crawl_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  presence_id uuid not null,
  job_id uuid,
  scrape_profile_id uuid,
  config jsonb not null default '{}' check (jsonb_typeof(config) = 'object'),
  status text not null check (status in ('done', 'empty', 'failed')),
  error text,
  signals jsonb not null default '{}' check (jsonb_typeof(signals) = 'object'),
  extracts jsonb not null default '{}' check (jsonb_typeof(extracts) = 'object'),
  stats jsonb not null default '{}' check (jsonb_typeof(stats) = 'object'),
  raw_path text,
  raw_bytes integer check (raw_bytes >= 0),
  screenshots jsonb not null default '[]' check (jsonb_typeof(screenshots) = 'array'),
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, presence_id) references core.presences (workspace_id, id) on delete cascade,
  foreign key (workspace_id, job_id) references core.jobs (workspace_id, id) on delete set null (job_id),
  foreign key (workspace_id, scrape_profile_id) references core.scrape_profiles (workspace_id, id) on delete set null (scrape_profile_id),
  check (finished_at >= started_at),
  check (status <> 'failed' or error is not null)
);

create unique index crawl_runs_one_per_job on core.crawl_runs (workspace_id, job_id) where job_id is not null;
create index crawl_runs_presence_idx on core.crawl_runs (workspace_id, presence_id, created_at desc);

create table core.registry_cache (
  country core.country_code not null,
  provider text not null check (btrim(provider) <> ''),
  id_kind text not null check (id_kind in ('tax', 'reg')),
  id_value text not null check (btrim(id_value) <> ''),
  data jsonb not null,
  fetched_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (country, provider, id_kind, id_value)
);

alter table core.registry_cache enable row level security;
select private.track_updated_at('core.registry_cache');

select private.setup_tenant_tables(array[
  'core.field_definitions', 'core.enrichers', 'core.scrape_profiles', 'core.signals', 'core.jobs', 'core.crawl_runs'
]::regclass[]);
