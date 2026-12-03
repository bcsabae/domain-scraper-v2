create table core.companies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  name text,
  legal_name text,
  country text check (country ~ '^[A-Z]{2}$'),
  tax_no text check (btrim(tax_no) <> ''),
  reg_no text check (btrim(reg_no) <> ''),
  phone text,
  address text,
  primary_contact_id uuid,
  attributes jsonb not null default '{}' check (jsonb_typeof(attributes) = 'object'),
  owner_id uuid,
  source text,
  merged_into_id uuid,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, owner_id) references core.members (workspace_id, user_id),
  foreign key (workspace_id, merged_into_id) references core.companies (workspace_id, id),
  check (merged_into_id <> id)
);

create unique index companies_tax_no_key on core.companies (workspace_id, country, tax_no) nulls not distinct
  where merged_into_id is null and tax_no is not null;
create unique index companies_reg_no_key on core.companies (workspace_id, country, reg_no) nulls not distinct
  where merged_into_id is null and reg_no is not null;
create index companies_attributes_idx on core.companies using gin (attributes jsonb_path_ops);
create index companies_merged_into_idx on core.companies (workspace_id, merged_into_id) where merged_into_id is not null;

create table core.contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  company_id uuid,
  kind text not null default 'person' check (kind in ('person', 'generic')),
  full_name text,
  role text,
  email extensions.citext check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone_e164 text check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  email_status text not null default 'unknown' check (email_status in ('unknown', 'valid', 'bounced')),
  source text,
  attributes jsonb not null default '{}' check (jsonb_typeof(attributes) = 'object'),
  merged_into_id uuid,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique nulls not distinct (workspace_id, company_id, id),
  foreign key (workspace_id, company_id) references core.companies (workspace_id, id) on delete cascade,
  foreign key (workspace_id, merged_into_id) references core.contacts (workspace_id, id),
  check (merged_into_id <> id)
);

create unique index contacts_email_key on core.contacts (workspace_id, email)
  where merged_into_id is null and email is not null;
create index contacts_company_idx on core.contacts (workspace_id, company_id);
create index contacts_attributes_idx on core.contacts using gin (attributes jsonb_path_ops);
create index contacts_merged_into_idx on core.contacts (workspace_id, merged_into_id) where merged_into_id is not null;

alter table core.companies
  add foreign key (workspace_id, id, primary_contact_id)
  references core.contacts (workspace_id, company_id, id)
  on delete set null (primary_contact_id);

create table core.presences (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  company_id uuid,
  contact_id uuid,
  kind text not null check (kind in ('domain', 'maps', 'facebook', 'linkedin', 'other')),
  identifier_norm text not null check (btrim(identifier_norm) <> ''),
  url text,
  attributes jsonb not null default '{}' check (jsonb_typeof(attributes) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, kind, identifier_norm),
  foreign key (workspace_id, company_id) references core.companies (workspace_id, id) on delete cascade,
  foreign key (workspace_id, contact_id) references core.contacts (workspace_id, id) on delete cascade,
  foreign key (workspace_id, company_id, contact_id) references core.contacts (workspace_id, company_id, id) on delete cascade,
  check (num_nonnulls(company_id, contact_id) >= 1)
);

create index presences_company_idx on core.presences (workspace_id, company_id);
create index presences_contact_idx on core.presences (workspace_id, contact_id);

create table core.segments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  kind text not null check (kind in ('static', 'filter')),
  filter jsonb,
  view jsonb not null default '{}' check (jsonb_typeof(view) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  check ((kind = 'filter') = (filter is not null))
);

create table core.segment_members (
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  segment_id uuid not null,
  company_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, segment_id, company_id),
  foreign key (workspace_id, segment_id) references core.segments (workspace_id, id) on delete cascade,
  foreign key (workspace_id, company_id) references core.companies (workspace_id, id) on delete cascade
);

create index segment_members_company_idx on core.segment_members (workspace_id, company_id);

select private.enable_workspace_rls(t), private.track_updated_at(t)
from unnest(array['core.companies', 'core.contacts', 'core.presences', 'core.segments', 'core.segment_members']::regclass[]) t;
