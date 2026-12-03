begin;
\ir _helpers.psql
select plan(9);

select has_schema('core');
select has_schema('api_v1');
select has_extension('pg_jsonschema');

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('bob@example.test') as bob \gset
select tests.create_user('carol@example.test') as carol \gset
select tests.create_workspace('Alpha', :'alice') as ws_a \gset
select tests.create_workspace('Beta', :'bob') as ws_b \gset
select tests.add_member(:'ws_a', :'carol', 'member');
select tests.add_member(:'ws_b', :'carol', 'member');

select tests.as_user(:'alice');
select results_eq(
  'select name from core.workspaces',
  array['Alpha'],
  'a member sees only their own workspace'
);
select is(private.current_workspace_id(), :'ws_a'::uuid, 'a single membership is the current workspace');

select tests.as_user(:'carol');
select throws_ok(
  'select private.current_workspace_id()',
  '22023',
  'workspace_ambiguous',
  'two memberships without a header is ambiguous'
);

select tests.as_user(:'carol', :'ws_b');
select is(private.current_workspace_id(), :'ws_b'::uuid, 'the header picks one of the member''s workspaces');

select tests.as_user(:'alice', :'ws_b');
select throws_ok(
  'select private.current_workspace_id()',
  '42501',
  'not_a_member',
  'the header cannot pick a foreign workspace'
);

select tests.as_anon();
select throws_ok('select 1 from core.members', '42501', null, 'anon cannot read core at all');

select * from finish();
rollback;
