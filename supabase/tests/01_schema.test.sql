begin;
\ir _helpers.psql
select tests.allow_direct_writes();
select plan(31);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('bob@example.test') as bob \gset
select tests.create_user('bot@example.test') as bot \gset
select tests.create_workspace('Alpha', :'alice') as ws_a \gset
select tests.create_workspace('Beta', :'bob') as ws_b \gset
select tests.add_member(:'ws_a', :'bot', 'integration');

insert into core.companies (workspace_id, name, country, tax_no) values (:'ws_a', 'A1', 'HU', '111') returning id as co_a \gset
insert into core.companies (workspace_id, name, country, tax_no) values (:'ws_b', 'B1', 'HU', '111') returning id as co_b \gset
insert into core.contacts (workspace_id, company_id, email) values (:'ws_a', :'co_a', 'x@a.test') returning id as ct_a \gset
insert into core.contacts (workspace_id, company_id, email) values (:'ws_b', :'co_b', 'x@a.test') returning id as ct_b \gset

select is_empty(
  $$select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'core' and c.relkind = 'r' and not c.relrowsecurity$$,
  'every core table has row level security'
);
select is_empty(
  $$select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'core' and c.relkind = 'r' and c.relname <> 'registry_cache'
      and not exists (select 1 from pg_policies p where p.schemaname = 'core' and p.tablename = c.relname)$$,
  'every tenant table has a policy'
);
select is_empty(
  $$select policyname from pg_policies where schemaname = 'core' and tablename = 'registry_cache'$$,
  'registry_cache has no policies'
);
select is_empty(
  $$select table_name from information_schema.columns c
    where c.table_schema = 'core'
      and c.table_name in (select relname from pg_class where relkind = 'r' and relnamespace = 'core'::regnamespace)
      and c.table_name not in ('workspaces', 'registry_cache')
    group by table_name
    having not bool_or(column_name = 'workspace_id')$$,
  'every table but workspaces and registry_cache carries workspace_id'
);

select tests.as_user(:'alice');
select results_eq('select name from core.companies', array['A1'], 'a member reads only their workspace''s companies');
select results_eq('select id from core.contacts', array[:'ct_a'::uuid], 'and only their contacts');
select throws_ok('select 1 from core.registry_cache', '42501', null, 'registry_cache is unreadable for clients');
select tests.as_admin();

select throws_ok(
  format($$insert into core.contacts (workspace_id, company_id) values (%L, %L)$$, :'ws_a', :'co_b'),
  '23503', null, 'a contact cannot point at another workspace''s company'
);
select throws_ok(
  format($$update core.companies set primary_contact_id = %L where id = %L$$, :'ct_b', :'co_a'),
  '23503', null, 'a primary contact cannot come from another workspace'
);
insert into core.companies (workspace_id, name) values (:'ws_a', 'A2') returning id as co_a2 \gset
select throws_ok(
  format($$update core.companies set primary_contact_id = %L where id = %L$$, :'ct_a', :'co_a2'),
  '23503', null, 'a primary contact must belong to the company'
);
select lives_ok(
  format($$update core.companies set primary_contact_id = %L where id = %L$$, :'ct_a', :'co_a'),
  'the company''s own contact can be primary'
);

select throws_ok(
  format($$insert into core.companies (workspace_id, country, tax_no) values (%L, 'HU', '111')$$, :'ws_a'),
  '23505', null, 'tax number is unique per country in a workspace'
);
insert into core.companies (workspace_id, country, reg_no) values (:'ws_a', 'HU', 'R1');
select throws_ok(
  format($$insert into core.companies (workspace_id, country, reg_no) values (%L, 'HU', 'R1')$$, :'ws_a'),
  '23505', null, 'registration number is unique per country in a workspace'
);
insert into core.companies (workspace_id, tax_no) values (:'ws_a', '999');
select throws_ok(
  format($$insert into core.companies (workspace_id, tax_no) values (%L, '999')$$, :'ws_a'),
  '23505', null, 'a missing country does not let a tax number repeat'
);
select lives_ok(
  format($$insert into core.companies (workspace_id, name) values (%L, 'no ids 1'), (%L, 'no ids 2')$$, :'ws_a', :'ws_a'),
  'companies without tax or reg numbers do not collide'
);
select lives_ok(
  format($$insert into core.companies (workspace_id, country, tax_no, merged_into_id) values (%L, 'HU', '111', %L)$$, :'ws_a', :'co_a'),
  'a merged company leaves the dedup space'
);
select throws_ok(
  format($$insert into core.contacts (workspace_id, email) values (%L, 'X@A.test')$$, :'ws_a'),
  '23505', null, 'contact email is unique per workspace, case-insensitive'
);
insert into core.presences (workspace_id, company_id, kind, identifier_norm) values (:'ws_a', :'co_a', 'domain', 'a.test');
select throws_ok(
  format($$insert into core.presences (workspace_id, company_id, kind, identifier_norm) values (%L, %L, 'domain', 'a.test')$$, :'ws_a', :'co_a2'),
  '23505', null, 'a presence identifier is unique per kind in a workspace'
);
select throws_ok(
  format($$insert into core.presences (workspace_id, company_id, contact_id, kind, identifier_norm) values (%L, %L, %L, 'linkedin', 'p')$$, :'ws_a', :'co_a2', :'ct_a'),
  '23503', null, 'a presence cannot name a company and a contact of another company'
);

insert into core.scrape_profiles (workspace_id, name, is_default) values (:'ws_a', 'default', true);
select throws_ok(
  format($$insert into core.scrape_profiles (workspace_id, name, is_default) values (%L, 'second', true)$$, :'ws_a'),
  '23505', null, 'only one default scrape profile per workspace'
);
select throws_ok(
  format($$update core.scrape_profiles set is_default = false where workspace_id = %L; set constraints all immediate$$, :'ws_a'),
  '22023', 'default_scrape_profile_required', 'a workspace with profiles keeps exactly one default'
);
select throws_ok(
  format($$insert into core.scrape_profiles (workspace_id, name, config) values (%L, 'bad', '{"crawl": {"max_pages": 0}}')$$, :'ws_a'),
  '23514', null, 'a profile config is validated against its JSON schema'
);

insert into core.pipelines (workspace_id, name, kind) values (:'ws_a', 'Outreach', 'outreach') returning id as p_out \gset
insert into core.pipelines (workspace_id, name, kind) values (:'ws_a', 'Sales', 'sales') returning id as p_sales \gset
insert into core.stages (workspace_id, pipeline_id, key, label, position) values (:'ws_a', :'p_out', 'new', 'New', 0) returning id as st_new \gset
insert into core.stages (workspace_id, pipeline_id, key, label, position) values (:'ws_a', :'p_sales', 'proposal', 'Proposal', 0) returning id as st_prop \gset
insert into core.mail_accounts (workspace_id, provider, login_email) values (:'ws_a', 'gmail', 'me@a.test') returning id as ma \gset
insert into core.sender_identities (workspace_id, mail_account_id, email) values (:'ws_a', :'ma', 'me@a.test') returning id as si \gset

select throws_ok(
  format($$insert into core.campaigns (workspace_id, pipeline_id, sender_identity_id, name) values (%L, %L, %L, 'c')$$, :'ws_a', :'p_sales', :'si'),
  '22023', 'pipeline_kind_mismatch', 'a campaign needs an outreach pipeline'
);
insert into core.campaigns (workspace_id, pipeline_id, sender_identity_id, name) values (:'ws_a', :'p_out', :'si', 'C1') returning id as camp \gset
select throws_ok(
  format($$insert into core.enrollments (workspace_id, campaign_id, company_id, pipeline_id, stage_id) values (%L, %L, %L, %L, %L)$$, :'ws_a', :'camp', :'co_a', :'p_sales', :'st_prop'),
  '23503', null, 'an enrollment stage must come from its campaign''s pipeline'
);
select lives_ok(
  format($$insert into core.enrollments (workspace_id, campaign_id, company_id, pipeline_id, stage_id) values (%L, %L, %L, %L, %L)$$, :'ws_a', :'camp', :'co_a', :'p_out', :'st_new'),
  'an enrollment in its campaign''s pipeline is accepted'
);
select throws_ok(
  format($$insert into core.enrollments (workspace_id, campaign_id, company_id, pipeline_id, stage_id) values (%L, %L, %L, %L, %L)$$, :'ws_a', :'camp', :'co_a', :'p_out', :'st_new'),
  '23505', null, 'a company is enrolled once per campaign'
);
select throws_ok(
  format($$insert into core.deals (workspace_id, company_id, pipeline_id, stage_id, name) values (%L, %L, %L, %L, 'd')$$, :'ws_a', :'co_a', :'p_out', :'st_new'),
  '22023', 'pipeline_kind_mismatch', 'a deal needs a sales pipeline'
);
select throws_ok(
  format($$update core.pipelines set kind = 'sales' where id = %L$$, :'p_out'),
  '22023', 'pipeline_kind_immutable', 'a pipeline cannot change kind'
);
select throws_ok(
  format($$update core.companies set owner_id = %L where id = %L$$, :'bot', :'co_a'),
  '22023', 'owner_must_be_active_person', 'integration users cannot own records'
);
select throws_ok(
  format($$update core.companies set merged_into_id = %L where id = %L$$, :'co_a2', :'co_a'),
  '22023', 'merge_depth_exceeded', 'a company others merged into cannot itself be merged'
);

insert into core.field_definitions (workspace_id, entity, key, label, type) values (:'ws_a', 'company', 'trade', 'Trade', 'text') returning id as fd_text \gset
select throws_ok(
  format($$insert into core.signals (workspace_id, name, field_definition_id, kind, value) values (%L, 's', %L, 'contains', '"x"')$$, :'ws_a', :'fd_text'),
  '22023', 'signal_field_must_be_boolean_company_field', 'a signal writes a boolean company field'
);

select * from finish();
rollback;
