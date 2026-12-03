begin;
\ir _helpers.psql
select plan(10);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('worker@example.test') as worker \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset
select tests.add_member(:'ws', :'worker', 'worker');
select tests.create_user('bob@example.test') as bob \gset
select tests.create_user('bobworker@example.test') as bob_worker \gset
select tests.create_workspace('Beta', :'bob') as ws_b \gset
select tests.add_member(:'ws_b', :'bob_worker', 'worker');

select tests.as_user(:'alice');
select api_v1.save_scrape_profile('{"name": "default"}');
select api_v1.define_field('company', 'revenue', 'Revenue', 'number');
select api_v1.save_enricher('{"kind": "registry", "name": "Registry", "config": {"provider": "registry_plugin"}, "trigger": "manual", "refresh_after": "180 days", "writes": ["legal_name", "revenue"]}') as enr \gset
select api_v1.upsert_company('{"name": "A", "country": "HU", "tax_no": "31415926-2-41"}', '[{"kind": "domain", "url": "a.test"}]') as co \gset
select api_v1.run_enricher(:'enr', array[:'co']::uuid[]);

select tests.as_user(:'worker');
select id as reg_job from api_v1.claim_jobs(array['registry'], 1, 'w1') \gset
select api_v1.save_registry_result(:'reg_job', 'w1', '{"country": "HU", "tax_no": "31415926-2-41", "reg_no": "01-09-999999", "record": {"CompanyName": "A Kft", "Sales": 100}, "cache_keys": {"tax": "31415926-2-41"}, "values": {"legal_name": "A Kft", "revenue": 100}}');
select api_v1.complete_job(:'reg_job', 'w1', '{}');

select tests.as_admin();
select is((select count(*)::int from core.registry_cache where id_kind = 'reg' and id_value = '01-09-999999'), 0, 'the record is not filed under a company number that did not find it');
select is((select data from core.registry_cache where id_kind = 'tax' and id_value = '31415926-2-41'), '{"CompanyName": "A Kft", "Sales": 100}'::jsonb, 'the shared cache keeps the raw registry record, not one workspace''s field values');
update core.registry_cache set fetched_at = now() - interval '10 days' where id_value = '31415926-2-41';

select tests.as_user(:'bob');
select api_v1.save_scrape_profile('{"name": "default"}');
select api_v1.save_enricher('{"kind": "registry", "name": "Registry", "config": {"provider": "registry_plugin"}, "trigger": "manual", "refresh_after": "180 days", "writes": ["legal_name"]}') as enr_b \gset
select api_v1.upsert_company('{"name": "B", "country": "HU", "tax_no": "31415926-2-41"}', '[{"kind": "domain", "url": "b.test"}]') as co_b \gset
select api_v1.run_enricher(:'enr_b', array[:'co_b']::uuid[]);
select tests.as_user(:'bob_worker');
select id as reg_job_b, context as reg_context from api_v1.claim_jobs(array['registry'], 1, 'w1') \gset
select is((:'reg_context'::jsonb) -> 'registry_cache', '{"CompanyName": "A Kft", "Sales": 100}'::jsonb, 'another workspace gets the fresh cached raw record with its job');
select api_v1.save_registry_result(:'reg_job_b', 'w1', '{"country": "HU", "tax_no": "31415926-2-41", "values": {"legal_name": "A Kft"}}');
select tests.as_admin();
select ok((select fetched_at < now() - interval '9 days' from core.registry_cache where id_kind = 'tax' and id_value = '31415926-2-41'), 'a result built from the cache leaves the cache and its age alone');
select is((select legal_name from core.companies where id = :'co_b'), 'A Kft', 'but still fills the company');

select tests.as_user(:'alice');
select api_v1.queue_crawl(array[:'co']::uuid[]);
select tests.as_user(:'worker');
select id as crawl_job, context as crawl_context from api_v1.claim_jobs(array['crawl'], 1, 'w1') \gset
select is((:'crawl_context'::jsonb) -> 'saved_run', 'null'::jsonb, 'a first crawl attempt has no saved run');
select api_v1.save_crawl_run(:'crawl_job', 'w1', '{"status": "empty"}') as run \gset
select tests.as_admin();
update core.jobs set locked_until = now() - interval '1 second' where id = :'crawl_job';
select private.reclaim_expired_jobs();
select tests.as_user(:'worker');
select context as retry_context from api_v1.claim_jobs(array['crawl'], 1, 'w2') \gset
select is((:'retry_context'::jsonb) #>> '{saved_run,id}', :'run', 'a retry after a saved run is told about it, so it does not crawl again');

select tests.as_user(:'alice');
select api_v1.save_mail_account('gmail', 'me@agency.test') as account \gset
select tests.as_admin();
select private.enqueue_job(:'ws', 'sync', 'sync-1', p_payload => jsonb_build_object('mail_account_id', :'account')) as sync_job \gset
select tests.as_user(:'worker');
select id from api_v1.claim_jobs(array['sync'], 1, 'w1');
select api_v1.complete_job(:'sync_job', 'w1', '{"cursor": "h-9"}');
select tests.as_admin();
select is((select sync_cursor from core.mail_accounts where id = :'account'), 'h-9', 'a sync without sender identities still advances the cursor');
select private.enqueue_job(:'ws', 'sync', 'sync-2', p_payload => jsonb_build_object('mail_account_id', :'account')) as sync_job2 \gset
select tests.as_user(:'worker');
select id from api_v1.claim_jobs(array['sync'], 1, 'w1');
select api_v1.complete_job(:'sync_job2', 'w1', '{}');
select tests.as_admin();
select is((select sync_cursor from core.mail_accounts where id = :'account'), 'h-9', 'a sync result without a cursor keeps it');
select is((select count(*)::int from core.registry_cache where id_value = '31415926-2-41'), 1, 'one cache row per identifier');

select * from finish();
rollback;
