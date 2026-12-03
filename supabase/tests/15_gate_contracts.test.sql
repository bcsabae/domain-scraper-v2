begin;
\ir _helpers.psql
select plan(9);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('worker@example.test') as worker \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset
select tests.add_member(:'ws', :'worker', 'worker');

select tests.as_user(:'alice');
select api_v1.save_scrape_profile('{"name": "default"}');
select api_v1.save_enricher('{"kind": "registry", "name": "Registry one", "config": {"provider": "registry_one"}, "trigger": "manual", "refresh_after": "180 days", "writes": ["legal_name"]}') as enr_one \gset
select api_v1.save_enricher('{"kind": "registry", "name": "Registry two", "config": {"provider": "registry_two"}, "trigger": "manual", "refresh_after": "180 days", "writes": ["legal_name"]}') as enr_two \gset
select api_v1.upsert_company('{"name": "A", "country": "HU", "tax_no": "27182818-2-41"}', '[{"kind": "domain", "url": "a.test"}]') as co \gset
select api_v1.run_enricher(:'enr_one', array[:'co']::uuid[]);

select tests.as_user(:'worker');
select id as job_one from api_v1.claim_jobs(array['registry'], 1, 'w1') \gset
select throws_ok(
  format($$select api_v1.save_registry_result(%L, 'w1', '{"country": "HU", "record": {"CompanyName": "X"}, "cache_keys": {"tax": "11111111-1-11"}, "values": {"legal_name": "X"}}')$$, :'job_one'),
  '22023', 'invalid_cache_key', 'a worker cannot file a registry record under a number its company does not hold'
);
select lives_ok(
  format($$select api_v1.save_registry_result(%L, 'w1', '{"country": "HU", "record": {"CompanyName": "A Kft"}, "cache_keys": {"tax": "27182818-2-41"}, "values": {"legal_name": "A Kft"}}')$$, :'job_one'),
  'under the company''s own number it may'
);
select api_v1.complete_job(:'job_one', 'w1', '{}');

select tests.as_user(:'alice');
select api_v1.run_enricher(:'enr_two', array[:'co']::uuid[]);
select tests.as_user(:'worker');
select context as ctx_two from api_v1.claim_jobs(array['registry'], 1, 'w1') \gset
select is((:'ctx_two'::jsonb) -> 'registry_cache', 'null'::jsonb, 'another registry provider never reads that provider''s cached record');

select throws_ok($$select api_v1.claim_jobs(array['crawl'], 1, 'w1', 5)$$, '22023', 'invalid_lease', 'a lease shorter than the minimum is refused');
select throws_ok($$select api_v1.claim_jobs(array['crawl'], 1, 'w1', 86400)$$, '22023', 'invalid_lease', 'and one longer than the maximum');

select tests.as_admin();
select throws_ok($$select private.conflict('send_in_progress')$$, '55000', 'send_in_progress', 'retry-later conflicts have their own SQLSTATE');

select tests.as_user(:'alice');
select api_v1.pick_contact(:'co', 'ann@a.test', null, 'Ann');
select api_v1.save_mail_account('gmail', 'me@agency.test') as account \gset
select api_v1.save_sender_identity(jsonb_build_object('mail_account_id', :'account', 'email', 'me@agency.test'));
select tests.as_admin();
select private.enqueue_job(:'ws', 'sync', 'sync-rel', p_payload => jsonb_build_object('mail_account_id', :'account')) as sync_job \gset
select tests.as_user(:'worker');
select id from api_v1.claim_jobs(array['sync'], 1, 'w1:a');
select is(
  api_v1.sync_relevance(:'sync_job', 'w1:a', '[{"key": "1", "from_email": "Ann@a.test"}, {"key": "2", "from_email": "news@else.test", "thread_id": "t-x"}, {"key": "3", "from_email": "me@agency.test", "to_emails": ["ann@a.test"]}]'),
  '{"relevant": ["1", "3"]}'::jsonb,
  'sync asks which mails matter before downloading them: known contacts and our threads only'
);
select throws_ok(
  format($$select api_v1.sync_relevance(%L, 'other', '[]')$$, :'sync_job'),
  '42501', 'lease_lost', 'only the lease holder may ask'
);
select tests.as_admin();
select is((select count(*)::int from core.messages), 0, 'asking stores nothing');

select * from finish();
rollback;
