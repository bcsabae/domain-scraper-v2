create table core.pipelines (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  kind text not null check (kind = any (private.pipeline_kinds())),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, name)
);

create table core.stages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  pipeline_id uuid not null,
  key core.field_key not null,
  label text not null check (btrim(label) <> ''),
  position integer not null check (position >= 0),
  kind text not null default 'open' check (kind = any (private.stage_kinds())),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, pipeline_id, id),
  unique (workspace_id, pipeline_id, key),
  unique (workspace_id, pipeline_id, position) deferrable initially deferred,
  foreign key (workspace_id, pipeline_id) references core.pipelines (workspace_id, id) on delete cascade
);

create table core.mail_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  provider text not null check (provider in ('gmail')),
  login_email extensions.citext not null,
  secret_ref text,
  sync_cursor text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, provider, login_email)
);

create table core.sender_identities (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  mail_account_id uuid not null,
  email extensions.citext not null,
  display_name text,
  signature_html text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, email),
  foreign key (workspace_id, mail_account_id) references core.mail_accounts (workspace_id, id) on delete cascade
);

create table core.templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9][a-z0-9_-]{0,62}$'),
  version integer not null check (version >= 1),
  active boolean not null default false,
  channel text not null default 'email' check (channel in ('email')),
  subject text,
  body text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, key, version),
  check (channel <> 'email' or subject is not null)
);

create unique index templates_one_active on core.templates (workspace_id, key) where active;

create table core.campaigns (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  pipeline_id uuid not null,
  sender_identity_id uuid not null,
  default_send_mode text not null default 'draft_only' check (default_send_mode = any (private.send_modes())),
  scrape_profile_id uuid,
  name text not null check (btrim(name) <> ''),
  status text not null default 'active' check (status = any (private.campaign_statuses())),
  view jsonb not null default '{}' check (jsonb_typeof(view) = 'object'),
  settings jsonb not null default '{}' check (jsonb_typeof(settings) = 'object'),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, id, pipeline_id),
  foreign key (workspace_id, pipeline_id) references core.pipelines (workspace_id, id),
  foreign key (workspace_id, sender_identity_id) references core.sender_identities (workspace_id, id),
  foreign key (workspace_id, scrape_profile_id) references core.scrape_profiles (workspace_id, id) on delete set null (scrape_profile_id)
);

alter table core.field_definitions
  add foreign key (workspace_id, campaign_id) references core.campaigns (workspace_id, id) on delete cascade;

create table core.qualification_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  campaign_id uuid not null,
  pipeline_id uuid not null,
  position integer not null check (position >= 0),
  condition jsonb not null check (jsonb_typeof(condition) = 'object'),
  stage_id uuid not null,
  outcome_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, campaign_id, position) deferrable initially deferred,
  foreign key (workspace_id, campaign_id, pipeline_id) references core.campaigns (workspace_id, id, pipeline_id) on delete cascade,
  foreign key (workspace_id, pipeline_id, stage_id) references core.stages (workspace_id, pipeline_id, id)
);

create table core.sequence_steps (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  campaign_id uuid not null,
  position integer not null check (position >= 0),
  channel text not null check (channel = any (private.step_channels())),
  delay_days integer not null default 0 check (delay_days >= 0),
  template_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, campaign_id, id),
  unique (workspace_id, campaign_id, position) deferrable initially deferred,
  foreign key (workspace_id, campaign_id) references core.campaigns (workspace_id, id) on delete cascade,
  foreign key (workspace_id, template_id) references core.templates (workspace_id, id),
  check (channel <> 'email' or template_id is not null)
);

create table core.enrollments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  campaign_id uuid not null,
  company_id uuid,
  contact_id uuid,
  pipeline_id uuid not null,
  stage_id uuid not null,
  outcome_reason text,
  current_step_id uuid,
  next_action_at timestamptz,
  owner_id uuid,
  source text,
  attributes jsonb not null default '{}' check (jsonb_typeof(attributes) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique nulls not distinct (workspace_id, company_id, id),
  foreign key (workspace_id, campaign_id, pipeline_id) references core.campaigns (workspace_id, id, pipeline_id) on delete cascade,
  foreign key (workspace_id, pipeline_id, stage_id) references core.stages (workspace_id, pipeline_id, id),
  foreign key (workspace_id, company_id) references core.companies (workspace_id, id) on delete cascade,
  foreign key (workspace_id, contact_id) references core.contacts (workspace_id, id) on delete cascade,
  foreign key (workspace_id, company_id, contact_id) references core.contacts (workspace_id, company_id, id) on delete cascade on update cascade,
  foreign key (workspace_id, campaign_id, current_step_id) references core.sequence_steps (workspace_id, campaign_id, id) on delete set null (current_step_id),
  foreign key (workspace_id, owner_id) references core.members (workspace_id, user_id),
  check (num_nonnulls(company_id, contact_id) >= 1)
);

create unique index enrollments_company_key on core.enrollments (workspace_id, campaign_id, company_id) where company_id is not null;
create unique index enrollments_contact_key on core.enrollments (workspace_id, campaign_id, contact_id) where contact_id is not null;
create index enrollments_board_idx on core.enrollments (workspace_id, campaign_id, stage_id);
create index enrollments_company_idx on core.enrollments (workspace_id, company_id);
create index enrollments_next_action_idx on core.enrollments (next_action_at) where next_action_at is not null;

create table core.deals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  company_id uuid not null,
  contact_id uuid,
  enrollment_id uuid,
  pipeline_id uuid not null,
  stage_id uuid not null,
  name text not null check (btrim(name) <> ''),
  value numeric check (value >= 0),
  currency text check (currency ~ '^[A-Z]{3}$'),
  expected_close date,
  closed_at timestamptz,
  outcome_reason text,
  owner_id uuid,
  attributes jsonb not null default '{}' check (jsonb_typeof(attributes) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, company_id, id),
  foreign key (workspace_id, company_id) references core.companies (workspace_id, id) on delete cascade,
  foreign key (workspace_id, company_id, contact_id) references core.contacts (workspace_id, company_id, id) on delete set null (contact_id) on update cascade,
  foreign key (workspace_id, company_id, enrollment_id) references core.enrollments (workspace_id, company_id, id) on delete set null (enrollment_id) on update cascade,
  foreign key (workspace_id, pipeline_id) references core.pipelines (workspace_id, id),
  foreign key (workspace_id, pipeline_id, stage_id) references core.stages (workspace_id, pipeline_id, id),
  foreign key (workspace_id, owner_id) references core.members (workspace_id, user_id),
  check (value is null or currency is not null)
);

create index deals_board_idx on core.deals (workspace_id, pipeline_id, stage_id);
create index deals_company_idx on core.deals (workspace_id, company_id);

create table core.messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  company_id uuid,
  enrollment_id uuid,
  contact_id uuid,
  sender_identity_id uuid,
  step_id uuid,
  template_id uuid,
  direction text not null check (direction in ('out', 'in')),
  delivery text check (delivery in ('gmail_draft', 'app_send')),
  status text not null check (status in ('draft', 'approved', 'scheduled', 'sent', 'received', 'failed', 'cancelled')),
  to_email extensions.citext,
  subject text,
  body text,
  provider_draft_id text,
  provider_message_id text,
  rfc822_message_id text,
  in_reply_to text,
  thread_id text,
  scheduled_at timestamptz,
  approved_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, company_id) references core.companies (workspace_id, id) on delete cascade,
  foreign key (workspace_id, enrollment_id) references core.enrollments (workspace_id, id) on delete cascade,
  foreign key (workspace_id, contact_id) references core.contacts (workspace_id, id) on delete cascade,
  foreign key (workspace_id, company_id, contact_id) references core.contacts (workspace_id, company_id, id) on delete cascade on update cascade,
  foreign key (workspace_id, company_id, enrollment_id) references core.enrollments (workspace_id, company_id, id) on delete cascade on update cascade,
  foreign key (workspace_id, sender_identity_id) references core.sender_identities (workspace_id, id) on delete set null (sender_identity_id),
  foreign key (workspace_id, step_id) references core.sequence_steps (workspace_id, id) on delete set null (step_id),
  foreign key (workspace_id, template_id) references core.templates (workspace_id, id),
  check ((direction = 'in') = (status = 'received')),
  check (status <> 'scheduled' or scheduled_at is not null),
  check (status <> 'sent' or sent_at is not null),
  check (direction = 'out' or delivery is null)
);

create unique index messages_provider_message_key on core.messages (workspace_id, sender_identity_id, provider_message_id) nulls not distinct
  where provider_message_id is not null;
create unique index messages_one_per_step on core.messages (workspace_id, enrollment_id, step_id)
  where direction = 'out' and status in ('draft', 'approved', 'scheduled', 'sent');
create index messages_enrollment_idx on core.messages (workspace_id, enrollment_id, created_at);
create index messages_contact_idx on core.messages (workspace_id, contact_id);
create index messages_thread_idx on core.messages (workspace_id, thread_id) where thread_id is not null;
create index messages_rfc822_idx on core.messages (workspace_id, rfc822_message_id) where rfc822_message_id is not null;
create index messages_due_idx on core.messages (scheduled_at) where status = 'scheduled';

create table core.tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  company_id uuid,
  contact_id uuid,
  enrollment_id uuid,
  deal_id uuid,
  step_id uuid,
  owner_id uuid,
  kind text not null check (kind = any (private.task_kinds())),
  due_at timestamptz,
  done_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, company_id) references core.companies (workspace_id, id) on delete cascade,
  foreign key (workspace_id, contact_id) references core.contacts (workspace_id, id) on delete cascade,
  foreign key (workspace_id, enrollment_id) references core.enrollments (workspace_id, id) on delete cascade,
  foreign key (workspace_id, deal_id) references core.deals (workspace_id, id) on delete cascade,
  foreign key (workspace_id, company_id, contact_id) references core.contacts (workspace_id, company_id, id) on delete cascade on update cascade,
  foreign key (workspace_id, company_id, enrollment_id) references core.enrollments (workspace_id, company_id, id) on delete cascade on update cascade,
  foreign key (workspace_id, company_id, deal_id) references core.deals (workspace_id, company_id, id) on delete cascade on update cascade,
  foreign key (workspace_id, step_id) references core.sequence_steps (workspace_id, id) on delete set null (step_id),
  foreign key (workspace_id, owner_id) references core.members (workspace_id, user_id),
  check (num_nonnulls(company_id, contact_id, enrollment_id, deal_id) >= 1)
);

create index tasks_open_idx on core.tasks (workspace_id, due_at) where done_at is null;
create index tasks_company_idx on core.tasks (workspace_id, company_id);

create table core.suppressions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  kind text not null check (kind in ('email', 'domain', 'phone')),
  value text not null check (btrim(value) <> '' and value = lower(btrim(value))),
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, kind, value)
);

select private.setup_tenant_tables(array[
  'core.pipelines', 'core.stages', 'core.mail_accounts', 'core.sender_identities', 'core.templates', 'core.campaigns',
  'core.qualification_rules', 'core.sequence_steps', 'core.enrollments', 'core.deals', 'core.messages', 'core.tasks',
  'core.suppressions'
]::regclass[]);
