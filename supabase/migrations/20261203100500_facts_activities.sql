create function private.source_priority(p_source text)
returns smallint
language sql
immutable
set search_path = ''
as $$
  select case p_source
    when 'manual' then 5
    when 'derived' then 4
    when 'registry' then 3
    when 'ai' then 2
    when 'crawl' then 1
    when 'form' then 1
  end::smallint
$$;

create table core.facts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  company_id uuid,
  contact_id uuid,
  enrollment_id uuid,
  deal_id uuid,
  field_key core.field_key not null,
  value jsonb check (jsonb_typeof(value) <> 'null'),
  source text not null check (private.source_priority(source) is not null),
  priority smallint not null generated always as (private.source_priority(source)) stored,
  enricher_id uuid,
  crawl_run_id uuid,
  source_url text,
  observed_at timestamptz not null default clock_timestamp(),
  seq bigint generated always as identity,
  retracted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, company_id) references core.companies (workspace_id, id) on delete cascade,
  foreign key (workspace_id, contact_id) references core.contacts (workspace_id, id) on delete cascade,
  foreign key (workspace_id, enrollment_id) references core.enrollments (workspace_id, id) on delete cascade,
  foreign key (workspace_id, deal_id) references core.deals (workspace_id, id) on delete cascade,
  foreign key (workspace_id, enricher_id) references core.enrichers (workspace_id, id) on delete set null (enricher_id),
  foreign key (workspace_id, crawl_run_id) references core.crawl_runs (workspace_id, id) on delete set null (crawl_run_id),
  check (num_nonnulls(company_id, contact_id, enrollment_id, deal_id) = 1)
);

create index facts_company_idx on core.facts (workspace_id, company_id, field_key) where company_id is not null;
create index facts_contact_idx on core.facts (workspace_id, contact_id, field_key) where contact_id is not null;
create index facts_enrollment_idx on core.facts (workspace_id, enrollment_id, field_key) where enrollment_id is not null;
create index facts_deal_idx on core.facts (workspace_id, deal_id, field_key) where deal_id is not null;
create index facts_crawl_run_idx on core.facts (workspace_id, crawl_run_id) where crawl_run_id is not null;

create function private.event_names()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'company.created', 'company.merged', 'contact.picked', 'fields.changed', 'enrollment.created',
    'enrollment.stage_changed', 'message.drafted', 'message.sent', 'message.received', 'task.due',
    'deal.created', 'deal.stage_changed', 'deal.closed', 'crawl.finished', 'job.dead'
  ]
$$;

create function private.is_webhook_event(p_event text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select p_event = 'manual' or p_event = any (private.event_names()) $$;

create table core.activities (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  company_id uuid,
  contact_id uuid,
  enrollment_id uuid,
  deal_id uuid,
  type text not null check (type = 'note' or type = any (private.event_names())),
  payload jsonb not null default '{}' check (jsonb_typeof(payload) = 'object'),
  actor_kind text not null check (actor_kind in ('user', 'enricher', 'system')),
  actor_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, company_id) references core.companies (workspace_id, id) on delete cascade,
  foreign key (workspace_id, contact_id) references core.contacts (workspace_id, id) on delete cascade,
  foreign key (workspace_id, enrollment_id) references core.enrollments (workspace_id, id) on delete cascade,
  foreign key (workspace_id, deal_id) references core.deals (workspace_id, id) on delete cascade,
  foreign key (workspace_id, company_id, contact_id) references core.contacts (workspace_id, company_id, id) on delete cascade on update cascade,
  foreign key (workspace_id, company_id, enrollment_id) references core.enrollments (workspace_id, company_id, id) on delete cascade on update cascade,
  foreign key (workspace_id, company_id, deal_id) references core.deals (workspace_id, company_id, id) on delete cascade on update cascade,
  check (actor_kind <> 'user' or actor_user_id is not null),
  check (type <> 'note' or num_nonnulls(company_id, contact_id, enrollment_id, deal_id) >= 1)
);

create index activities_company_idx on core.activities (workspace_id, company_id, created_at desc) where company_id is not null;
create index activities_contact_idx on core.activities (workspace_id, contact_id, created_at desc) where contact_id is not null;
create index activities_enrollment_idx on core.activities (workspace_id, enrollment_id, created_at desc) where enrollment_id is not null;
create index activities_deal_idx on core.activities (workspace_id, deal_id, created_at desc) where deal_id is not null;

create table core.webhooks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  event text not null check (private.is_webhook_event(event)),
  filter jsonb not null default '{}' check (jsonb_typeof(filter) = 'object'),
  options jsonb not null default '{}' check (jsonb_typeof(options) = 'object'),
  url text not null check (private.is_http_url(url)),
  secret_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id)
);

create index webhooks_event_idx on core.webhooks (workspace_id, event);

select private.setup_tenant_tables(array['core.facts', 'core.activities', 'core.webhooks']::regclass[]);
