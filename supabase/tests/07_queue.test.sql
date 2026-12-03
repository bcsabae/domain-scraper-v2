begin;
\ir _helpers.psql
select plan(45);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('worker@example.test') as worker \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset
select tests.add_member(:'ws', :'worker', 'worker');

select tests.as_user(:'alice');
select api_v1.save_scrape_profile('{"name": "default", "config": {"crawl": {"max_pages": 30}}}') as prof_default \gset
select api_v1.save_scrape_profile('{"name": "shops", "is_default": false, "config": {"crawl": {"max_depth": 1}}}') as prof_shops \gset
select api_v1.save_signal('{"name": "Cart", "field_key": "has_cart", "kind": "contains", "value": "cart"}') as sig \gset
select api_v1.define_field('company', 'engine', 'Engine', 'text');
select api_v1.save_enricher('{"kind": "registry", "name": "Registry", "config": {"provider": "registry_plugin"}, "trigger": "after_crawl", "condition": {"field": "tax_no", "op": "exists"}}') as enr_registry \gset
select api_v1.save_enricher('{"kind": "ai_prompt", "name": "AI", "config": {"provider": "llm"}, "writes": ["engine"]}') as enr_ai \gset
select api_v1.save_enricher('{"kind": "maps", "name": "Maps", "config": {"provider": "maps_plugin"}}') as enr_maps \gset
select api_v1.save_pipeline('{"name": "Out", "kind": "outreach", "stages": [{"key": "new"}, {"key": "contacted"}, {"key": "replied"}, {"key": "no_cart", "kind": "lost"}]}') as p_out \gset
select api_v1.save_mail_account('gmail', 'me@agency.test') as account \gset
select api_v1.save_sender_identity(jsonb_build_object('mail_account_id', :'account', 'email', 'me@agency.test')) as sender \gset
select api_v1.create_campaign(jsonb_build_object(
  'name', 'C', 'pipeline_id', :'p_out', 'sender_identity_id', :'sender', 'scrape_profile_id', :'prof_shops',
  'settings', '{"stage_on_sent": "contacted", "stage_on_reply": "replied"}'::jsonb
)) as camp \gset
select api_v1.save_qualification_rules(:'camp', '[{"condition": {"field": "has_cart", "op": "eq", "value": false}, "stage_key": "no_cart", "outcome_reason": "no cart"}]');
select api_v1.save_template('{"key": "t", "subject": "Hi", "body": "Hello {{full_name}}"}') as tpl \gset
select api_v1.save_sequence_steps(:'camp', jsonb_build_array(jsonb_build_object('channel', 'email', 'template_id', :'tpl')));

select api_v1.upsert_company('{"name": "A", "country": "HU", "tax_no": "111"}', '[{"kind": "domain", "url": "a.test"}]') as co_a \gset
select api_v1.upsert_company('{"name": "B"}', '[{"kind": "domain", "url": "b.test"}]') as co_b \gset
select api_v1.enroll(:'camp', array[:'co_a', :'co_b']::uuid[]);
select is(
  (select array_agg(distinct scrape_profile_id) from core.jobs where kind = 'crawl'),
  array[:'prof_shops'::uuid],
  'enrolling uncrawled companies queues crawls with the campaign''s profile'
);
select is(api_v1.queue_crawl(array[:'co_a']::uuid[]), 0, 'a duplicate crawl is refused while one is queued');

select tests.as_user(:'worker');
select id as job1, context from api_v1.claim_jobs(array['crawl'], 1, 'w1') \gset
select ok(:'job1' is not null, 'a worker claims a job');
select is((:'context'::jsonb) -> 'presence' ->> 'identifier' in ('a.test', 'b.test'), true, 'the claim carries the website');
select is((:'context'::jsonb) #> '{config,profile,crawl,max_depth}', '1'::jsonb, 'and the campaign profile over the default');
select is((:'context'::jsonb) #> '{config,default,crawl,max_pages}', '30'::jsonb, 'and the default profile');
select is(jsonb_array_length((:'context'::jsonb) -> 'signals'), 1, 'and every enabled signal');
select id as job2 from api_v1.claim_jobs(array['crawl'], 5, 'w2') \gset
select isnt(:'job2'::uuid, :'job1'::uuid, 'a second claimer gets a different job');
select is_empty($$select * from api_v1.claim_jobs(array['crawl'], 5, 'w3')$$, 'running jobs are never handed out twice');
select tests.as_admin();
select results_eq(
  format($$select status, locked_by, attempts, locked_until > now() from core.jobs where id = %L$$, :'job1'),
  $$values ('running'::text, 'w1'::text, 1, true)$$,
  'a claimed job runs under its worker''s lease'
);
select tests.as_user(:'worker');
select ok(api_v1.renew_job(:'job1', 600) > now() + interval '5 minutes', 'renew_job extends the lease');

select tests.as_admin();
select company_id as job1_company from core.jobs where id = :'job1' \gset
select tests.as_user(:'worker');
select api_v1.save_crawl_run(:'job1', '{"status": "done", "signals": {"Cart": false}, "facts": {"engine": "custom"}, "raw_path": "r/1.jsonl.gz", "raw_bytes": 1200, "screenshots": [{"url": "https://x", "kind": "home", "path": "s/1.png", "w": 1280, "h": 800}]}') as run1 \gset
select tests.as_user(:'alice');
select results_eq(
  format($$select attributes ->> 'has_cart', attributes ->> 'engine' from core.companies where id = %L$$, :'job1_company'),
  $$values ('false', 'custom')$$,
  'save_crawl_run writes signal and check facts'
);
select is((select crawl_run_id from core.facts where field_key = 'has_cart' and company_id = :'job1_company'), :'run1'::uuid, 'facts point at their crawl');
select is((select payload ->> 'status' from api_v1.timeline where type = 'crawl.finished'), 'done', 'crawl.finished is emitted');
select is((select stage_key from api_v1.campaign_board where company_id = :'job1_company'), 'no_cart', 'crawl results re-run the qualification rules');
select is(
  (select count(*)::int from core.jobs where kind = 'registry' and company_id = :'co_a'),
  case when :'job1_company'::uuid = :'co_a'::uuid then 1 else 0 end,
  'after_crawl enrichers are queued when their condition holds'
);

select tests.as_user(:'worker');
select lives_ok(format($$select api_v1.complete_job(%L, '{"pages": 12}')$$, :'job1'), 'complete_job');
select tests.as_admin();
select is((select status from core.jobs where id = :'job1'), 'done', 'the job is done');
select tests.as_user(:'worker');
select throws_ok(format($$select api_v1.complete_job(%L)$$, :'job1'), '22023', 'job_not_running', 'a finished job cannot be completed again');

select is(api_v1.fail_job(:'job2', 'timeout'), 'queued', 'a failed job is retried');
select tests.as_admin();
select ok((select run_after > now() from core.jobs where id = :'job2'), 'after a backoff');
select tests.as_admin();
update core.jobs set run_after = now(), max_attempts = 2 where id = :'job2';
select tests.as_user(:'worker');
select id from api_v1.claim_jobs(array['crawl'], 1, 'w1');
select is(api_v1.fail_job(:'job2', 'timeout again'), 'dead', 'after max_attempts the job is dead');
select tests.as_user(:'alice');
select is((select payload ->> 'last_error' from api_v1.timeline where type = 'job.dead'), 'timeout again', 'job.dead is emitted with the error');

select tests.as_admin();
select private.enqueue_job(:'ws', 'crawl', 'lease-test', p_presence_id => (select id from core.presences where company_id = :'co_a')) as job3 \gset
select tests.as_user(:'worker');
select id from api_v1.claim_jobs(array['crawl'], 1, 'crashed-worker');
select tests.as_admin();
update core.jobs set locked_until = now() - interval '1 second' where id = :'job3';
select is(private.reclaim_expired_jobs(), 1, 'an expired lease is reclaimed');
select results_eq(
  format($$select status, last_error from core.jobs where id = %L$$, :'job3'),
  $$values ('queued'::text, 'lease_expired'::text)$$,
  'and the job is queued again'
);

select tests.as_user(:'alice');
select api_v1.pick_contact(:'co_a', 'ann@a.test', null, 'Ann') as ann \gset
select id as enr_a from core.enrollments where company_id = :'co_a' \gset
select api_v1.move_stage(:'enr_a', 'new');
select api_v1.draft_message(:'enr_a') as msg \gset
select api_v1.approve_message(:'msg');
select tests.as_user(:'worker');
select id as send_job, context as send_context from api_v1.claim_jobs(array['send'], 1, 'w1') \gset
select is((:'send_context'::jsonb) #>> '{message,to_email}', 'ann@a.test', 'a send job carries the message');
select is((:'send_context'::jsonb) #>> '{mail_account,login_email}', 'me@agency.test', 'and the mailbox to use');
select api_v1.complete_job(:'send_job', '{"provider_draft_id": "d-1"}');
select tests.as_admin();
select is((select provider_draft_id from core.messages where id = :'msg'), 'd-1', 'a created Gmail draft is remembered');
select tests.as_user(:'alice');
select api_v1.send_now(:'msg');
select tests.as_user(:'worker');
select id as send_job2 from api_v1.claim_jobs(array['send'], 1, 'w1') \gset
select api_v1.complete_job(:'send_job2', '{"provider_message_id": "m-1", "thread_id": "t-1", "rfc822_message_id": "<r1@x>"}');
select tests.as_admin();
select results_eq(
  format($$select status, thread_id from core.messages where id = %L$$, :'msg'),
  $$values ('sent'::text, 't-1'::text)$$,
  'a completed send records the message as sent'
);
select tests.as_user(:'worker');

select is(
  api_v1.save_messages(:'sender', '[{"provider_message_id": "in-1", "thread_id": "t-1", "from_email": "ann@a.test", "subject": "Re: Hi", "body": "Interested", "received_at": "2026-12-03T10:00:00Z"}]', 'h-2'),
  1, 'save_messages stores a reply'
);
select is(
  api_v1.save_messages(:'sender', '[{"provider_message_id": "in-1", "thread_id": "t-1", "from_email": "ann@a.test"}]', 'h-3'),
  0, 'the same reply is stored once'
);
select tests.as_user(:'alice');
select results_eq(
  format($$select enrollment_id, direction, status from api_v1.inbox where subject = 'Re: Hi'$$),
  format($$values (%L::uuid, 'in'::text, 'received'::text)$$, :'enr_a'),
  'the reply is matched to its enrollment by thread'
);
select results_eq(
  format($$select stage_key, next_action_at from api_v1.campaign_board where id = %L$$, :'enr_a'),
  $$values ('replied'::text, null::timestamptz)$$,
  'a reply stops the sequence and applies stage_on_reply'
);
select is((select count(*)::int from api_v1.timeline where type = 'message.received'), 1, 'message.received is emitted once');
select is((select sync_cursor from core.mail_accounts where id = :'account'), 'h-3', 'the sync cursor is kept');

select api_v1.add_suppression('email', 'ann@a.test', 'asked');
select tests.as_admin();
update core.messages set status = 'scheduled', scheduled_at = now() where id = :'msg';
select private.enqueue_job(:'ws', 'send', 'suppressed-send', p_payload => jsonb_build_object('message_id', :'msg', 'action', 'send')) as supp_job \gset
select tests.as_user(:'worker');
select is_empty($$select * from api_v1.claim_jobs(array['send'], 5, 'w1')$$, 'a send to a suppressed recipient is never handed out');
select tests.as_admin();
select results_eq(
  format($$select (select status from core.jobs where id = %L), (select status from core.messages where id = %L)$$, :'supp_job', :'msg'),
  $$values ('failed'::text, 'failed'::text)$$,
  'it fails with the message'
);

select tests.as_user(:'alice');
select api_v1.maps_search('bakers', 'Pecs', :'camp') as maps_job \gset
select tests.as_user(:'worker');
select id from api_v1.claim_jobs(array['enrich'], 1, 'w1');
select api_v1.complete_job(:'maps_job', '{"companies": [{"values": {"name": "Bakery"}, "presences": [{"kind": "domain", "url": "bakery.test"}]}]}');
select tests.as_user(:'alice');
select is((select source from api_v1.companies where domain = 'bakery.test'), 'maps search', 'maps results become companies');
select is((select count(*)::int from api_v1.campaign_board where domain = 'bakery.test' and campaign_id = :'camp'), 1, 'and join the campaign that searched');

select tests.as_admin();
select private.enqueue_job(:'ws', 'registry', 'reg-test', p_company_id => :'co_a', p_enricher_id => :'enr_registry') as reg_job \gset
select tests.as_user(:'worker');
select id from api_v1.claim_jobs(array['registry'], 5, 'w1');
select throws_ok(format($$select api_v1.save_registry_result(%L, '{"country": "HU", "values": {}}')$$, :'reg_job'), '22023', 'registry_result_empty', 'an empty registry result is a failure');
select api_v1.save_registry_result(:'reg_job', '{"country": "HU", "tax_no": "111", "values": {"legal_name": "A Kft"}}');
select tests.as_user(:'alice');
select is((select legal_name from api_v1.companies where id = :'co_a'), 'A Kft', 'registry values land as registry facts');
select tests.as_admin();
select is((select data #>> '{values,legal_name}' from core.registry_cache where country = 'HU' and id_kind = 'tax' and id_value = '111'), 'A Kft', 'and in the shared registry cache');

select tests.as_admin();
update core.mail_accounts set secret_ref = 'vault-token' where id = :'account';
select is(private.queue_gmail_sync(), 1, 'connected mailboxes get a sync job');
select is(private.queue_gmail_sync(), 0, 'once');
select is(
  (select array_agg(jobname order by jobname) from cron.job),
  array['emit-due-tasks', 'queue-due-recrawls', 'queue-gmail-sync', 'reclaim-expired-jobs', 'schedule-due-steps'],
  'the scheduled functions are registered with pg_cron'
);

select * from finish();
rollback;
