begin;
\ir _helpers.psql
select plan(6);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('worker@example.test') as worker \gset
select tests.create_user('stranger@example.test') as stranger \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset
select tests.add_member(:'ws', :'worker', 'worker');

create function pg_temp.worker_rpcs()
returns text[] language sql as $$
  select array['claim_jobs', 'renew_job', 'release_job', 'complete_job', 'fail_job', 'save_crawl_run', 'save_registry_result', 'save_messages', 'sync_relevance', 'read_secret']
$$;

create function pg_temp.not_refused(p_worker_rpcs boolean)
returns setof text
language plpgsql
as $$
declare
  v_fn record;
  v_args text;
begin
  for v_fn in
    select p.proname, p.oid from pg_proc p
    where p.pronamespace = 'api_v1'::regnamespace
      and (p.proname = any (pg_temp.worker_rpcs())) = p_worker_rpcs
  loop
    select string_agg('null::' || format_type(t, null), ', ' order by ord)
    into v_args
    from pg_proc p, unnest(p.proargtypes::oid[]) with ordinality as a(t, ord) where p.oid = v_fn.oid;
    begin
      execute format('select * from api_v1.%I(%s)', v_fn.proname, coalesce(v_args, ''));
      return next v_fn.proname;
    exception
      when insufficient_privilege then null;
      when others then return next v_fn.proname || ': ' || sqlstate;
    end;
  end loop;
end;
$$;
grant execute on function pg_temp.not_refused(boolean), pg_temp.worker_rpcs() to authenticated;

select is_empty(
  $$select p.proname from pg_proc p where p.pronamespace = 'api_v1'::regnamespace
    and p.proname in ('ingest_lead', 'store_mailbox_token') and has_function_privilege('authenticated', p.oid, 'execute')$$,
  'service-role RPCs are not executable by logged-in users'
);
select is_empty(
  $$select p.proname from pg_proc p where p.pronamespace = 'api_v1'::regnamespace and has_function_privilege('anon', p.oid, 'execute')$$,
  'nothing in api_v1 is executable anonymously'
);

select tests.as_user(:'worker');
select is_empty($$select * from pg_temp.not_refused(false)$$, 'the worker is refused by every client RPC');
select tests.as_user(:'stranger');
select is_empty($$select * from pg_temp.not_refused(false)$$, 'a non-member is refused by every client RPC');
select is_empty($$select * from pg_temp.not_refused(true)$$, 'a non-member is refused by every worker RPC');
select tests.as_user(:'alice');
select is_empty($$select * from pg_temp.not_refused(true)$$, 'a member is refused by every worker RPC');

select * from finish();
rollback;
