begin;
\ir _helpers.psql
select tests.allow_direct_writes();
select plan(37);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('dave@example.test') as dave \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset
select tests.create_workspace('Beta', :'alice') as ws_b \gset
select tests.add_member(:'ws', :'dave', 'member');
update core.members set deactivated_at = now() where user_id = :'dave';

select is_empty(
  $$select conrelid::regclass::text || ' ' || conname from pg_constraint
    where contype = 'f' and connamespace = 'core'::regnamespace
      and confrelid not in ('auth.users'::regclass, 'core.workspaces'::regclass)
      and not exists (
        select 1 from unnest(conkey) k join pg_attribute a on a.attrelid = conrelid and a.attnum = k
        where a.attname = 'workspace_id'
      )$$,
  'every link between tenant tables includes workspace_id'
);
select is_empty(
  $$select tablename from pg_policies where schemaname = 'core' and permissive = 'PERMISSIVE' and qual not like '%readable_workspaces%'$$,
  'every permissive policy filters by the readable workspaces'
);
select is_empty(
  $$select p.tablename from pg_policies p
    where p.schemaname = 'core' and p.policyname = 'workspace_read' and p.tablename <> 'workspaces'
      and not exists (
        select 1 from pg_policies r
        where r.schemaname = 'core' and r.tablename = p.tablename and r.permissive = 'RESTRICTIVE'
          and r.qual like '%selected_workspace%'
      )$$,
  'every tenant table limits reads to the selected workspace'
);
select is_empty(
  $$select c.relname from pg_class c
    where c.relnamespace = 'core'::regnamespace and c.relkind = 'r'
      and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'set_updated_at')$$,
  'every table keeps updated_at current'
);
select is_empty(
  $$select table_name || ' ' || privilege_type from information_schema.role_table_grants
    where table_schema = 'core' and grantee in ('anon', 'authenticated') and privilege_type <> 'SELECT'$$,
  'clients have no write grant on any core table'
);

select is_empty(
  $$select conrelid::regclass::text || ' ' || conname from pg_constraint
    where contype = 'f' and connamespace = 'core'::regnamespace and not condeferrable$$,
  'every core foreign key is deferrable, so merges can repoint in any order'
);
select is_empty(
  $$select c.relname from pg_class c where c.relnamespace = 'api_v1'::regnamespace and c.relkind = 'v'
    and not coalesce('security_invoker=on' = any (c.reloptions) or 'security_invoker=true' = any (c.reloptions), false)$$,
  'every api_v1 view reads through row level security'
);

select tests.company(:'ws', 'A') as co_a \gset
select tests.company(:'ws', 'B') as co_b \gset
select tests.company(:'ws_b', 'Foreign') as co_foreign \gset
select tests.contact(:'ws', :'co_a', 'a@a.test') as ct_a \gset
select tests.contact(:'ws', :'co_b', 'b@b.test') as ct_b \gset
select tests.pipeline(:'ws', 'outreach') as p_out \gset
select tests.pipeline(:'ws', 'sales') as p_sales \gset
select tests.pipeline(:'ws', 'sales') as p_sales2 \gset
select tests.campaign(:'ws', :'p_out') as camp \gset
select tests.campaign(:'ws') as camp2 \gset

select throws_ok(
  format($$insert into core.facts (workspace_id, company_id, field_key, value, source) values (%L, %L, 'x', '1', 'crawl')$$, :'ws', :'co_foreign'),
  '23503', null, 'a fact cannot point at another workspace''s company'
);
select throws_ok(
  format($$insert into core.enrollments (workspace_id, campaign_id, company_id, pipeline_id, stage_id) values (%L, %L, %L, %L, %L)$$,
    :'ws', :'camp', :'co_a', :'p_out', tests.stage(tests.pipeline(:'ws_b', 'outreach'), 'new')),
  '23503', null, 'an enrollment cannot use another workspace''s stage'
);

insert into core.deals (workspace_id, company_id, pipeline_id, stage_id, name) values (:'ws', :'co_b', :'p_sales', tests.stage(:'p_sales', 'new'), 'D') returning id as deal_b \gset
select throws_ok(
  format($$insert into core.tasks (workspace_id, contact_id, deal_id, kind) values (%L, %L, %L, 'call')$$, :'ws', :'ct_a', :'deal_b'),
  '23503', null, 'a task cannot link a contact and a deal of different companies'
);
insert into core.tasks (workspace_id, contact_id, kind) values (:'ws', :'ct_a', 'call') returning id as task_a \gset
select is((select company_id from core.tasks where id = :'task_a'), :'co_a'::uuid, 'a task''s company is derived from its contact');
select throws_ok(
  format($$insert into core.activities (workspace_id, contact_id, deal_id, type, actor_kind) values (%L, %L, %L, 'note', 'system')$$, :'ws', :'ct_a', :'deal_b'),
  '23503', null, 'an activity cannot link parents of different companies'
);

select tests.enroll(:'camp', :'co_a') as enr_a \gset
select throws_ok(
  format($$insert into core.enrollments (workspace_id, campaign_id, contact_id, pipeline_id, stage_id) values (%L, %L, %L, %L, %L)$$, :'ws', :'camp', :'ct_a', :'p_out', tests.stage(:'p_out', 'new')),
  '23505', null, 'a contact-only enrollment of an enrolled company is a duplicate'
);
select lives_ok(
  format($$insert into core.enrollments (workspace_id, campaign_id, contact_id, pipeline_id, stage_id) values (%L, %L, %L, %L, %L)$$, :'ws', :'camp', :'ct_b', :'p_out', tests.stage(:'p_out', 'new')),
  'a contact-only enrollment is accepted'
);
select throws_ok(
  format($$insert into core.enrollments (workspace_id, campaign_id, company_id, contact_id, pipeline_id, stage_id) values (%L, %L, %L, %L, %L, %L)$$, :'ws', :'camp', :'co_b', :'ct_b', :'p_out', tests.stage(:'p_out', 'new')),
  '23505', null, 'a contact is enrolled once per campaign'
);

select throws_ok(
  format($$insert into core.messages (workspace_id, enrollment_id, contact_id, direction, status) values (%L, %L, %L, 'out', 'draft')$$, :'ws', :'enr_a', :'ct_b'),
  '23503', null, 'a message cannot mix an enrollment and a contact of different companies'
);
insert into core.templates (workspace_id, key, version, subject, body) values (:'ws', 't', 1, 's', 'b') returning id as tpl \gset
insert into core.sequence_steps (workspace_id, campaign_id, position, channel, template_id) values (:'ws', :'camp2', 0, 'email', :'tpl') returning id as step_other \gset
select throws_ok(
  format($$insert into core.messages (workspace_id, enrollment_id, step_id, direction, status) values (%L, %L, %L, 'out', 'draft')$$, :'ws', :'enr_a', :'step_other'),
  '22023', 'step_not_in_enrollment_campaign', 'a message step must belong to the enrollment''s campaign'
);
select throws_ok(
  format($$insert into core.messages (workspace_id, enrollment_id, direction, status) values (%L, %L, 'in', 'draft')$$, :'ws', :'enr_a'),
  '23514', null, 'an inbound message is always received'
);

select throws_ok(
  format($$insert into core.deals (workspace_id, company_id, pipeline_id, stage_id, name) values (%L, %L, %L, %L, 'd')$$, :'ws', :'co_a', :'p_sales', tests.stage(:'p_sales2', 'new')),
  '23503', null, 'a deal stage must come from the deal''s pipeline'
);
select throws_ok(
  format($$insert into core.qualification_rules (workspace_id, campaign_id, pipeline_id, position, condition, stage_id) values (%L, %L, %L, 0, '{}', %L)$$, :'ws', :'camp', :'p_out', tests.stage(:'p_sales', 'new')),
  '23503', null, 'a qualification rule stage must come from the campaign''s pipeline'
);
select throws_ok(
  format($$update core.campaigns set pipeline_id = %L where id = %L$$, tests.pipeline(:'ws', 'outreach'), :'camp'),
  '23503', null, 'a campaign with enrollments cannot switch pipeline'
);
select throws_ok(
  format($$update core.deals set pipeline_id = %L where id = %L$$, :'p_out', :'deal_b'),
  '22023', 'pipeline_kind_mismatch', 'a deal cannot move to an outreach pipeline'
);

insert into core.companies (workspace_id, name, merged_into_id) values (:'ws', 'loser', :'co_a') returning id as loser \gset
select throws_ok(
  format($$update core.companies set merged_into_id = %L where id = %L$$, :'loser', :'co_b'),
  '22023', 'merge_depth_exceeded', 'nothing merges into an already merged company'
);
select throws_ok(
  format($$update core.contacts set merged_into_id = %L where id = %L$$, (select tests.definer(format($q$insert into core.contacts (workspace_id, merged_into_id) values (%L, %L) returning id$q$, :'ws', :'ct_a'))), :'ct_b'),
  '22023', 'merge_depth_exceeded', 'contacts merge one level deep too'
);
delete from core.companies where id = :'co_a';
select is_empty(format($$select 1 from core.companies where id = %L$$, :'loser'), 'erasing a company erases the rows merged into it');

select throws_ok(
  format($$update core.companies set owner_id = %L where id = %L$$, :'dave', :'co_b'),
  '22023', 'owner_must_be_active_person', 'a deactivated member cannot own records'
);
update core.contacts set archived_at = now() where id = :'ct_b';
select throws_ok(
  format($$update core.companies set primary_contact_id = %L where id = %L$$, :'ct_b', :'co_b'),
  '22023', 'primary_contact_unavailable', 'an archived contact cannot become primary'
);

insert into core.segments (workspace_id, name, kind, filter) values (:'ws', 'f', 'filter', '{}') returning id as seg \gset
select throws_ok(
  format($$insert into core.segment_members (workspace_id, segment_id, company_id) values (%L, %L, %L)$$, :'ws', :'seg', :'co_b'),
  '22023', 'segment_not_static', 'only static segments have members'
);

insert into core.jobs (workspace_id, kind, idempotency_key) values (:'ws', 'crawl', 'k') returning id as job \gset
select throws_ok(
  format($$insert into core.jobs (workspace_id, kind, idempotency_key) values (%L, 'crawl', 'k')$$, :'ws'),
  '23505', null, 'a queued job blocks a duplicate idempotency key'
);
update core.jobs set status = 'done' where id = :'job';
select lives_ok(
  format($$insert into core.jobs (workspace_id, kind, idempotency_key) values (%L, 'crawl', 'k')$$, :'ws'),
  'a finished job frees its idempotency key'
);

update core.templates set active = true where id = :'tpl';
insert into core.templates (workspace_id, key, version, subject, body) values (:'ws', 't', 2, 's', 'b2') returning id as tpl2 \gset
select throws_ok(
  format($$update core.templates set active = true where id = %L$$, :'tpl2'),
  '23505', null, 'one active version per template key'
);
insert into core.suppressions (workspace_id, kind, value) values (:'ws', 'email', 'x@y.test');
select throws_ok(
  format($$insert into core.suppressions (workspace_id, kind, value) values (%L, 'email', 'x@y.test')$$, :'ws'),
  '23505', null, 'a suppression is stored once'
);
select throws_ok(
  format($$insert into core.sequence_steps (workspace_id, campaign_id, position, channel) values (%L, %L, 0, 'call'); set constraints all immediate$$, :'ws', :'camp2'),
  '23505', null, 'step positions are unique per campaign'
);

insert into core.field_definitions (workspace_id, entity, key, label, type) values (:'ws', 'company', 'has_cart', 'Cart', 'boolean') returning id as fd \gset
select lives_ok(
  format($$insert into core.signals (workspace_id, name, field_definition_id, kind, value) values (%L, 'cart', %L, 'contains_any', '["cart", "kosar"]')$$, :'ws', :'fd'),
  'a signal on a boolean company field is accepted'
);
select throws_ok(
  format($$insert into core.signals (workspace_id, name, field_definition_id, kind, value) values (%L, 'cart2', %L, 'contains', '"x"')$$, :'ws', :'fd'),
  '23505', null, 'a field is written by one signal'
);
select throws_ok(
  format($$update core.field_definitions set type = 'text' where id = %L$$, :'fd'),
  '22023', 'field_used_by_signal', 'a signal''s field keeps its shape'
);

select throws_ok(
  format($$insert into core.scrape_profiles (workspace_id, name) values (%L, 'first'); set constraints all immediate$$, :'ws'),
  '22023', 'default_scrape_profile_required', 'the first profile of a workspace must be the default'
);

select * from finish();
rollback;
