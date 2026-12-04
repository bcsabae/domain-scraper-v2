begin;
\ir _helpers.psql
select plan(53);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('worker@example.test') as worker \gset
select tests.create_user('bob@example.test') as bob \gset
select tests.create_user('bobworker@example.test') as bob_worker \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset
select tests.create_workspace('Beta', :'bob') as ws_b \gset
select tests.add_member(:'ws', :'worker', 'worker');
select tests.add_member(:'ws_b', :'bob_worker', 'worker');

select tests.as_user(:'alice');
select api_v1.save_scrape_profile('{"name": "default", "config": {"crawl": {"max_pages": 30}}}') as prof_default \gset
select api_v1.save_scrape_profile('{"name": "shops", "is_default": false, "config": {"crawl": {"max_depth": 1}}}') as prof_shops \gset
select api_v1.save_signal('{"name": "Cart", "field_key": "has_cart", "kind": "contains", "value": "cart"}') as sig \gset
select api_v1.define_field('company', 'engine', 'Engine', 'text');
select api_v1.define_field('company', 'revenue', 'Revenue', 'number');
select api_v1.save_enricher('{"kind": "registry", "name": "Registry", "config": {"provider": "registry_plugin"}, "trigger": "after_crawl", "writes": ["legal_name", "revenue"], "condition": {"field": "tax_no", "op": "exists"}}') as enr_registry \gset
select api_v1.save_enricher('{"kind": "ai_prompt", "name": "AI", "config": {"provider": "llm"}, "trigger": "after_crawl", "writes": ["engine"], "condition": {"field": "revenue", "op": "exists"}}') as enr_ai \gset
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
select api_v1.save_template('{"key": "f", "subject": "Again", "body": "Any news, {{full_name}}?"}') as tpl_f \gset
select api_v1.save_sequence_steps(:'camp', jsonb_build_array(
  jsonb_build_object('channel', 'email', 'template_id', :'tpl'),
  jsonb_build_object('channel', 'email', 'delay_days', 5, 'template_id', :'tpl_f')
));

select api_v1.upsert_company('{"name": "A", "country": "HU", "tax_no": "111"}', '[{"kind": "domain", "url": "a.test"}]') as co_a \gset
select api_v1.enroll(:'camp', array[:'co_a']::uuid[]) as enr_a \gset
select is((select scrape_profile_id from core.jobs where kind = 'crawl'), :'prof_shops'::uuid, 'enrolling an uncrawled company queues its crawl with the campaign profile');
select is(api_v1.queue_crawl(array[:'co_a']::uuid[]), 0, 'a duplicate crawl is refused while one is queued');

select tests.as_user(:'worker');
select id as crawl_a, context from api_v1.claim_jobs(array['crawl'], 1, 'w1') \gset
select is((:'context'::jsonb) #>> '{presence,identifier}', 'a.test', 'the claim carries the website');
select is((:'context'::jsonb) #> '{config,profile,crawl,max_depth}', '1'::jsonb, 'the campaign profile');
select is((:'context'::jsonb) #> '{config,default,crawl,max_pages}', '30'::jsonb, 'the default profile');
select is(jsonb_array_length((:'context'::jsonb) -> 'signals'), 1, 'and every enabled signal');
select is_empty($$select * from api_v1.claim_jobs(array['crawl'], 5, 'w2')$$, 'a running job is never handed out twice');
select throws_ok(format($$select api_v1.complete_job(%L, 'w2')$$, :'crawl_a'), '42501', 'lease_lost', 'only the lease holder can finish a job');
select ok(api_v1.renew_job(:'crawl_a', 'w1', 600) > now() + interval '5 minutes', 'the holder renews its lease');
select throws_ok(format($$select api_v1.save_crawl_run(%L, 'w1', '{"status": "weird"}')$$, :'crawl_a'), '22023', 'invalid_crawl_status', 'crawl results are validated');

select api_v1.save_crawl_run(:'crawl_a', 'w1', jsonb_build_object('status', 'done', 'signals', '{"Cart": true}'::jsonb, 'facts', '{"engine": "custom"}'::jsonb, 'raw_path', :'ws' || '/' || :'crawl_a' || '/pages.jsonl.gz', 'raw_bytes', 1200, 'screenshots', jsonb_build_array(jsonb_build_object('url', 'https://a.test/', 'kind', 'home', 'path', :'ws' || '/' || :'crawl_a' || '/home.jpg', 'w', 1280, 'h', 800)))) as run1 \gset
select is(api_v1.save_crawl_run(:'crawl_a', 'w1', '{"status": "done"}'), :'run1'::uuid, 'saving the same job twice returns the first run');
select tests.as_admin();
select results_eq(
  format($$select attributes ->> 'has_cart', attributes ->> 'engine', (select count(*)::int from core.activities where type = 'crawl.finished') from core.companies where id = %L$$, :'co_a'),
  $$values ('true', 'custom', 1)$$,
  'signals and checks become facts and crawl.finished fires once'
);
select is(
  (select array(select jsonb_object_keys(payload) order by 1) from core.activities where type = 'crawl.finished'),
  array['company_id', 'crawl_run_id', 'presence_id', 'status'],
  'crawl.finished payload'
);
select is((select count(*)::int from core.jobs where kind = 'registry' and company_id = :'co_a'), 1, 'after the crawl the registry enricher is queued');
select is((select count(*)::int from core.jobs where enricher_id = :'enr_ai'), 0, 'the AI enricher waits for its condition');

select tests.as_user(:'worker');
select api_v1.complete_job(:'crawl_a', 'w1', '{}');
select id as reg_job from api_v1.claim_jobs(array['registry'], 1, 'w1') \gset
select throws_ok(format($$select api_v1.save_registry_result(%L, 'w1', '{"country": "HU", "values": {"name": "Hijack"}}')$$, :'reg_job'), '22023', 'field_not_writable', 'an enricher only writes its declared fields');
select api_v1.save_registry_result(:'reg_job', 'w1', '{"country": "HU", "tax_no": "111", "values": {"legal_name": "A Kft", "revenue": 1000000}}');
select tests.as_admin();
select is((select legal_name from core.companies where id = :'co_a'), 'A Kft', 'registry values land on the company');
select is((select count(*)::int from core.jobs where enricher_id = :'enr_ai' and company_id = :'co_a'), 1, 'registry data unlocks the next enricher in the chain');
select is((select count(*)::int from core.jobs where enricher_id = :'enr_registry' and company_id = :'co_a'), 1, 'without re-queuing the registry itself');
select tests.as_user(:'worker');
select api_v1.complete_job(:'reg_job', 'w1', '{}');
select id as ai_job, context as ai_context from api_v1.claim_jobs(array['enrich'], 1, 'w1') \gset
select is(
  (:'ai_context'::jsonb) #>> '{crawl_run,raw_path}', :'ws' || '/' || :'crawl_a' || '/pages.jsonl.gz',
  'an AI enricher gets the company''s latest finished crawl (pages and extracts)'
);
select is(
  (:'ai_context'::jsonb) #>> '{crawl_run,screenshots,0,path}', :'ws' || '/' || :'crawl_a' || '/home.jpg',
  'and its screenshots, so a prompt can include them'
);
select api_v1.complete_job(:'ai_job', 'w1', '{"values": {}}');

select tests.as_user(:'bob_worker');
select throws_ok(format($$select api_v1.complete_job(%L, 'w1')$$, :'reg_job'), 'P0002', 'job_not_found', 'another workspace''s worker cannot touch the job');

select tests.as_admin();
select private.enqueue_job(:'ws', 'webhook', 'wh-1', p_payload => '{"webhook_id": null}') as wh_job \gset
update core.jobs set max_attempts = 1 where id = :'wh_job';
insert into core.webhooks (workspace_id, event, url) values (:'ws', 'job.dead', 'https://down.test');
select tests.as_user(:'worker');
select id from api_v1.claim_jobs(array['webhook'], 1, 'w1');
select is(api_v1.fail_job(:'wh_job', 'w1', 'connection refused'), 'dead', 'a job out of attempts is dead');
select tests.as_admin();
select is(
  (select array(select jsonb_object_keys(payload) order by 1) from core.activities where type = 'job.dead'),
  array['attempts', 'job_id', 'kind', 'last_error'],
  'job.dead payload'
);
select is((select count(*)::int from core.jobs where kind = 'webhook'), 1, 'a dead webhook delivery does not trigger more webhooks');

select private.enqueue_job(:'ws', 'crawl', 'lease-test', p_presence_id => (select id from core.presences where company_id = :'co_a'), p_company_id => :'co_a') as job3 \gset
update core.jobs set max_attempts = 2 where id = :'job3';
select tests.as_user(:'worker');
select id from api_v1.claim_jobs(array['crawl'], 1, 'crashed');
select tests.as_admin();
update core.jobs set locked_until = now() - interval '1 second' where id = :'job3';
select is(private.reclaim_expired_jobs(), 1, 'an expired lease is reclaimed');
select is((select status || ':' || last_error from core.jobs where id = :'job3'), 'queued:lease_expired', 'and queued again at once');
select tests.as_user(:'worker');
select id from api_v1.claim_jobs(array['crawl'], 1, 'w2');
select throws_ok(format($$select api_v1.fail_job(%L, 'crashed', 'late')$$, :'job3'), '42501', 'lease_lost', 'the crashed worker can no longer act on it');
select tests.as_admin();
update core.jobs set locked_until = now() - interval '1 second' where id = :'job3';
select private.reclaim_expired_jobs();
select is((select status from core.jobs where id = :'job3'), 'dead', 'an expired lease at max attempts is dead');

select tests.as_user(:'alice');
select api_v1.pick_contact(:'co_a', 'ann@a.test', null, 'Ann') as ann \gset
select api_v1.draft_message(:'enr_a') as msg \gset
select api_v1.approve_message(:'msg');
select tests.as_user(:'worker');
select id as send_job, context as send_context from api_v1.claim_jobs(array['send'], 1, 'w1') \gset
select is((:'send_context'::jsonb) #>> '{message,to_email}', 'ann@a.test', 'a send job carries the message');
select is((:'send_context'::jsonb) #>> '{mail_account,login_email}', 'me@agency.test', 'and the mailbox to use');
select api_v1.complete_job(:'send_job', 'w1', '{"provider_draft_id": "d-1", "thread_id": "t-1"}');
select tests.as_admin();
select private.enqueue_job(:'ws', 'sync', 'sync-test', p_payload => jsonb_build_object('mail_account_id', :'account')) as sync_job \gset
select tests.as_user(:'worker');
select id from api_v1.claim_jobs(array['sync'], 1, 'w1');
select is(
  api_v1.save_messages(:'sync_job', 'w1', :'sender', '[{"direction": "out", "provider_message_id": "m-1", "thread_id": "t-1", "to_email": "Ann@a.test", "rfc822_message_id": "<edited@x>"}]', 'h-1'),
  1, 'a Gmail draft the user sent (even edited) is picked up by the sync through its thread'
);
select tests.as_admin();
select results_eq(
  format($$select m.status, m.direction, e.next_action_at::date from core.messages m join core.enrollments e on e.id = m.enrollment_id where m.id = %L$$, :'msg'),
  $$values ('sent'::text, 'out'::text, (now() + interval '5 days')::date)$$,
  'it is recorded as sent, not as a reply, and the follow-up is scheduled'
);

update core.enrollments set next_action_at = now() - interval '1 minute' where id = :'enr_a';
update core.campaigns set default_send_mode = 'scheduled' where id = :'camp';
select is(private.schedule_due_steps(), 1, 'a due email step is acted on');
select results_eq(
  format($$select status, delivery from core.messages where enrollment_id = %L and id <> %L$$, :'enr_a', :'msg'),
  $$values ('scheduled'::text, 'app_send'::text)$$,
  'in scheduled mode the follow-up goes out by itself'
);
select is(private.schedule_due_steps(), 0, 'a step is acted on once');

select tests.as_user(:'worker');
select is(
  api_v1.save_messages(:'sync_job', 'w1', :'sender', '[{"provider_message_id": "in-1", "thread_id": "t-1", "from_email": "ann@a.test", "subject": "Re: Hi"}]', 'h-2'),
  1, 'save_messages stores a reply'
);
select is(api_v1.save_messages(:'sync_job', 'w1', :'sender', '[{"provider_message_id": "in-1", "thread_id": "t-1"}]', 'h-3'), 0, 'the same reply is stored once');
select is(
  api_v1.save_messages(:'sync_job', 'w1', :'sender', '[{"provider_message_id": "in-x", "thread_id": "t-other", "from_email": "stranger@else.test", "subject": "Newsletter"}]', 'h-4'),
  0, 'mail outside our threads from unknown senders is not stored'
);
select tests.as_admin();
select results_eq(
  format($$select (select key::text from core.stages where id = e.stage_id), e.next_action_at,
    (select status from core.messages where enrollment_id = e.id and direction = 'out' and status <> 'sent'),
    (select count(*)::int from core.jobs where kind = 'send' and status = 'queued')
    from core.enrollments e where e.id = %L$$, :'enr_a'),
  $$values ('replied'::text, null::timestamptz, 'cancelled'::text, 0)$$,
  'a reply moves the lead, stops the sequence and cancels the pending follow-up'
);
select is(
  (select array(select jsonb_object_keys(payload) order by 1) from core.activities where type = 'message.received'),
  array['enrollment_id', 'message_id', 'sender_identity_id', 'thread_id'],
  'message.received payload'
);
select is((select sync_cursor from core.mail_accounts where id = :'account'), null, 'save_messages never moves the cursor (only the completed sync does)');

select tests.as_user(:'alice');
select api_v1.upsert_company('{"name": "Lost"}') as co_lost \gset
select api_v1.pick_contact(:'co_lost', 'x@lost.test', null, 'X');
select api_v1.enroll(:'camp', array[:'co_lost']::uuid[]) as enr_lost \gset
select api_v1.move_stage(:'enr_lost', 'no_cart', 'no cart');
select tests.as_admin();
update core.enrollments set next_action_at = now() - interval '1 minute' where id = :'enr_lost';
select private.schedule_due_steps();
select is_empty(format($$select 1 from core.messages where enrollment_id = %L$$, :'enr_lost'), 'a lost lead gets no follow-up');

select tests.as_user(:'alice');
select api_v1.upsert_company('{"name": "Blank"}') as co_blank \gset
select api_v1.enroll(:'camp', array[:'co_blank']::uuid[]) as enr_blank \gset
select tests.as_admin();
update core.enrollments set next_action_at = now() - interval '1 minute' where id = :'enr_blank';
select private.schedule_due_steps();
select is((select kind || ':' || notes from core.tasks where enrollment_id = :'enr_blank'), 'todo:no_recipient', 'a step that cannot be drafted becomes a to-do with the reason');
update core.campaigns set status = 'paused' where id = :'camp';
update core.enrollments set next_action_at = now() - interval '1 minute' where id = :'enr_blank';
select is(private.schedule_due_steps(), 0, 'a paused campaign sends nothing');

select tests.as_user(:'alice');
select api_v1.add_suppression('email', 'ann@a.test', 'asked');
select tests.as_admin();
update core.messages set status = 'scheduled', scheduled_at = now() where id = :'msg';
select private.enqueue_job(:'ws', 'send', 'suppressed-send', p_payload => jsonb_build_object('message_id', :'msg', 'action', 'send')) as supp_job \gset
select tests.as_user(:'worker');
select is_empty($$select * from api_v1.claim_jobs(array['send'], 5, 'w1')$$, 'a send to a suppressed recipient is never handed out');
select tests.as_admin();
select is((select status from core.jobs where id = :'supp_job') || ':' || (select status from core.messages where id = :'msg'), 'failed:failed', 'it fails with its message');

select tests.as_user(:'alice');
select api_v1.update_campaign(:'camp', '{"status": "active"}');
select api_v1.maps_search('bakers', 'Pecs', :'camp') as maps_job \gset
select tests.as_user(:'worker');
select id from api_v1.claim_jobs(array['enrich'], 5, 'w1');
select api_v1.complete_job(:'maps_job', 'w1', '{"companies": [{"values": {"name": "Bakery"}, "presences": [{"kind": "domain", "url": "bakery.test"}]}]}');
select tests.as_user(:'alice');
select is((select source from api_v1.companies where domain = 'bakery.test'), 'maps search', 'maps results become companies');
select is((select count(*)::int from api_v1.campaign_board where domain = 'bakery.test' and campaign_id = :'camp'), 1, 'and join the campaign that searched');

select tests.as_admin();
update core.workspaces set settings = settings || '{"recrawl_after_days": "oops"}' where id = :'ws';
select is(private.queue_due_recrawls(), 0, 'a bad recrawl setting skips that workspace without failing the run');
update core.workspaces set settings = settings || '{"recrawl_after_days": 1}' where id = :'ws';
update core.crawl_runs set finished_at = now() - interval '2 days', started_at = null;
update core.jobs set status = 'done', locked_by = null, locked_until = null where kind = 'crawl' and status in ('queued', 'running');
select ok(private.queue_due_recrawls() >= 1, 'stale websites are queued for a recrawl');
update core.mail_accounts set secret_ref = 'vault-token' where id = :'account';
select is(private.queue_gmail_sync(), 1, 'connected mailboxes get a sync job, once');
select is(
  (select array_agg(jobname order by jobname) from cron.job),
  array['emit-due-tasks', 'purge-expired-oauth-states', 'queue-due-recrawls', 'queue-gmail-sync', 'reclaim-expired-jobs', 'schedule-due-steps'],
  'the scheduled functions are registered with pg_cron'
);

select * from finish();
rollback;
