begin;
\ir _helpers.psql
select plan(20);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('bob@example.test') as bob \gset
select tests.create_user('carol@example.test') as carol \gset
select tests.create_user('dave@example.test') as dave \gset
select tests.create_user('worker@example.test') as worker \gset
select tests.create_workspace('Alpha', :'alice') as ws_a \gset
select tests.create_workspace('Beta', :'bob') as ws_b \gset
select tests.add_member(:'ws_a', :'carol', 'member');
select tests.add_member(:'ws_b', :'carol', 'member');
select tests.add_member(:'ws_a', :'dave', 'member');
select tests.add_member(:'ws_a', :'worker', 'worker');
update core.members set deactivated_at = now() where user_id = :'dave';

select tests.as_user(:'alice');
select results_eq('select name from core.workspaces', array['Alpha'], 'a member sees only their own workspace');
select is(tests.definer('select private.current_workspace_id()')::uuid, :'ws_a'::uuid, 'a single membership is the current workspace');
select is(tests.definer('select private.user_workspace()')::uuid, :'ws_a'::uuid, 'an owner passes the client check');
select throws_ok($$select tests.definer('select private.worker_workspace()')$$, '42501', 'forbidden', 'an owner fails the worker check');

select results_eq('select count(*)::int from core.members', array[4], 'a member sees their workspace''s members only');
select throws_ok($$insert into core.workspaces (name) values ('x')$$, '42501', null, 'members cannot write workspaces directly');
select throws_ok($$update core.members set role = 'owner'$$, '42501', null, 'members cannot write members directly');
select throws_ok($$delete from core.members$$, '42501', null, 'members cannot delete members directly');

select tests.as_user(:'worker');
select is_empty('select 1 from core.workspaces', 'a worker reads nothing through the tables');
select is(tests.definer('select private.worker_workspace()')::uuid, :'ws_a'::uuid, 'a worker passes the worker check');
select throws_ok($$select tests.definer('select private.user_workspace()')$$, '42501', 'forbidden', 'a worker fails the client check');

select tests.as_user(:'carol');
select throws_ok($$select tests.definer('select private.current_workspace_id()')$$, '22023', 'workspace_ambiguous', 'two memberships without a header is ambiguous');

select tests.as_user(:'carol', :'ws_b');
select is(tests.definer('select private.current_workspace_id()')::uuid, :'ws_b'::uuid, 'the header picks one of the member''s workspaces');

select tests.as_user(:'alice', :'ws_b');
select throws_ok($$select tests.definer('select private.current_workspace_id()')$$, '42501', 'not_a_member', 'the header cannot pick a foreign workspace');

select tests.as_user(:'dave');
select throws_ok($$select tests.definer('select private.current_workspace_id()')$$, '42501', 'not_a_member', 'a deactivated membership is ignored');
select is_empty('select 1 from core.workspaces', 'a deactivated member sees no workspace');

select tests.act_as('authenticated', jsonb_build_object('sub', :'alice', 'role', 'authenticated'), '{"x-workspace-id": "nope"}');
select throws_ok($$select tests.definer('select private.current_workspace_id()')$$, '22023', 'invalid_workspace_header', 'a malformed header is rejected');

select tests.as_admin();
select is_empty(
  $$select p.oid::regprocedure::text
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('core', 'private')
      and p.oid::regprocedure::text not in ('private.readable_workspaces()', 'private.selected_workspace()', 'private.fact_entity(core.facts)', 'private.placeholders(text)', 'private.member_email(uuid)', 'private.segment_company_ids(uuid)', 'private.primary_domain(uuid,uuid)', 'private.latest_crawl_attempt(uuid,uuid)', 'private.can_join_topic(text)', 'private.my_role(uuid)', 'private.fact_subject_id(core.facts)', 'private.can_read_crawl_object(text,text)', 'private.can_write_crawl_object(text,text)', 'private.can_delete_crawl_object(text,text)')
      and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))$$,
  'internal functions are not executable by clients'
);
select is_empty(
  $$select p.oid::regprocedure::text
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'api_v1' and has_function_privilege('anon', p.oid, 'execute')$$,
  'anon cannot execute any api function'
);

select tests.as_anon();
select throws_ok('select 1 from core.members', '42501', null, 'anon cannot read core at all');

select * from finish();
rollback;
