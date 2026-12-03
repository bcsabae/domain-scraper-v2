begin;
\ir _helpers.psql
select plan(14);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('mia@example.test') as mia \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset
select tests.add_member(:'ws', :'mia', 'member');

select tests.as_user(:'alice');
select api_v1.rotate_ingest_key();
select results_eq(
  $$select name, role, settings ? 'ingest_key_hash' from api_v1.workspaces$$,
  $$values ('Alpha'::text, 'owner'::text, false)$$,
  'a member lists their workspaces with their role and never the key hash'
);
select api_v1.save_pipeline('{"name": "Out", "kind": "outreach", "stages": [{"key": "new"}]}') as p_out \gset
select api_v1.save_mail_account('gmail', 'me@agency.test') as account \gset
select api_v1.save_sender_identity(jsonb_build_object('mail_account_id', :'account', 'email', 'me@agency.test')) as sender \gset
select api_v1.create_campaign(jsonb_build_object('name', 'C', 'pipeline_id', :'p_out', 'sender_identity_id', :'sender')) as camp \gset

select lives_ok(format($$select api_v1.update_workspace_settings(jsonb_build_object('recrawl_after_days', 30, 'ingest_campaign_id', %L, 'packs', '{"hu-webshop": 1}'::jsonb))$$, :'camp'), 'an owner updates workspace settings');
select is((select settings ->> 'recrawl_after_days' from api_v1.workspaces), '30', 'and they are stored');
select throws_ok($$select api_v1.update_workspace_settings('{"recrawl_after_days": "soon"}')$$, '22023', 'invalid_workspace_settings', 'settings follow their schema');
select throws_ok($$select api_v1.update_workspace_settings('{"ingest_key_hash": "x"}')$$, '22023', 'invalid_workspace_settings', 'the key hash cannot be set');
select throws_ok(format($$select api_v1.update_workspace_settings(jsonb_build_object('ingest_campaign_id', %L))$$, gen_random_uuid()), 'P0002', 'campaign_not_found', 'the form campaign must exist');
select tests.as_user(:'mia');
select throws_ok($$select api_v1.update_workspace_settings('{"recrawl_after_days": 1}')$$, '42501', 'forbidden', 'only an owner changes workspace settings');

select tests.as_admin();
insert into core.webhooks (workspace_id, event, url) values (:'ws', 'fields.changed', 'https://n8n.example/hook');
select tests.as_user(:'alice');
select api_v1.upsert_company('{"name": "Gone Ltd"}', '[{"kind": "domain", "url": "gone.example"}]') as co \gset
select api_v1.pick_contact(:'co', 'person@gone.example', '+36301112222', 'Person') as ct \gset
select api_v1.enroll(:'camp', array[:'co']::uuid[]);
select tests.as_admin();
insert into core.ingest_submissions (workspace_id, payload) values (:'ws', '{"contact": {"email": "person@gone.example"}}');
select tests.as_user(:'mia');
select throws_ok(format($$select api_v1.erase_company(%L)$$, :'co'), '42501', 'forbidden', 'only an owner erases data');
select tests.as_user(:'alice');
select lives_ok(format($$select api_v1.erase_company(%L, true)$$, :'co'), 'erase_company');
select tests.as_admin();

create function pg_temp.tables_mentioning(p_text text)
returns setof text language plpgsql as $$
declare
  v_table regclass;
  v_found boolean;
begin
  for v_table in select c.oid::regclass from pg_class c where c.relnamespace = 'core'::regnamespace and c.relkind = 'r' and c.relname <> 'suppressions' loop
    execute format('select exists (select 1 from %s t where strpos(lower(to_jsonb(t)::text), lower($1)) > 0)', v_table) into v_found using p_text;
    if v_found then
      return next v_table::text;
    end if;
  end loop;
end;
$$;

select is_empty($$select * from pg_temp.tables_mentioning('person@gone.example')$$, 'no table keeps the erased email');
select is((select count(*)::int from core.suppressions where value = 'person@gone.example'), 1, 'erasing with suppression keeps a do-not-contact entry');

update core.mail_accounts set secret_ref = private.put_secret(:'ws' || ':mailbox:' || :'account', '{"refresh_token": "r"}') where id = :'account';
delete from core.campaigns where id = :'camp';
delete from core.sender_identities where id = :'sender';
delete from core.mail_accounts where id = :'account';
select is_empty(format($$select 1 from vault.secrets where name = %L$$, :'ws' || ':mailbox:' || :'account'), 'a deleted mailbox takes its token out of Vault');

insert into core.ingest_submissions (workspace_id, payload, created_at) values (:'ws', '{}', now() - interval '40 days');
insert into core.jobs (workspace_id, kind, status, updated_at) values (:'ws', 'crawl', 'done', now() - interval '100 days');
select is(private.purge_old_records(), 2, 'old form submissions and finished jobs are purged');

select tests.as_user(:'alice');
select ok(private.can_join_topic('workspace:' || :'ws'), 'a member may listen to their workspace topic');

select * from finish();
rollback;
