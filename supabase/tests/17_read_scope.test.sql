begin;
\ir _helpers.psql
select plan(11);

select tests.create_user('ian@example.test') as ian \gset
select tests.create_user('bea@example.test') as bea \gset
select tests.create_workspace('Client A', :'ian') as ws_a \gset
select tests.create_workspace('Client B', :'bea') as ws_b \gset
select tests.add_member(:'ws_b', :'ian', 'member');

select tests.as_user(:'ian', :'ws_a');
select api_v1.upsert_company('{"name": "Alpha Kft"}', '[{"kind": "domain", "url": "alpha.test"}]') as co_a \gset
select api_v1.add_note(jsonb_build_object('company_id', :'co_a'), 'note in A');
select tests.as_user(:'ian', :'ws_b');
select api_v1.upsert_company('{"name": "Beta Kft"}', '[{"kind": "domain", "url": "beta.test"}]') as co_b \gset

select tests.as_user(:'ian', :'ws_a');
select results_eq($$select name from api_v1.companies$$, $$values ('Alpha Kft'::text)$$, 'a login in two workspaces reads only the workspace it chose');
select is((select count(*)::int from api_v1.timeline), (select count(*)::int from api_v1.timeline where company_id = :'co_a'), 'the timeline too');
select is((select count(*)::int from api_v1.members), 1, 'and only that workspace''s members');
select is((select count(*)::int from api_v1.workspaces), 2, 'the workspace list still shows every workspace of the login');

select tests.as_user(:'ian', :'ws_b');
select results_eq($$select name from api_v1.companies$$, $$values ('Beta Kft'::text)$$, 'switching the header switches what it reads');
select is_empty(format($$select 1 from api_v1.company_detail where id = %L$$, :'co_a'), 'another workspace''s record is not found by id');

select tests.as_user(:'ian');
select throws_ok($$select count(*) from api_v1.companies$$, '22023', 'workspace_ambiguous', 'without a header, a login in two workspaces must choose, for reads as for writes');

select tests.as_user(:'bea');
select results_eq($$select name from api_v1.companies$$, $$values ('Beta Kft'::text)$$, 'a login in one workspace needs no header');
select tests.as_user(:'bea', :'ws_a');
select throws_ok($$select count(*) from api_v1.companies$$, '42501', 'not_a_member', 'a header naming a foreign workspace is refused');

select tests.as_user(:'ian');
select is((select count(*)::int from api_v1.workspaces), 2, 'without a header the login can still list its workspaces to pick one');

select tests.as_admin();
update core.members set deactivated_at = now() where workspace_id = :'ws_b' and user_id = :'ian';
select tests.as_user(:'ian', :'ws_b');
select throws_ok($$select count(*) from api_v1.companies$$, '42501', 'not_a_member', 'a deactivated membership no longer selects a workspace');

select * from finish();
rollback;
