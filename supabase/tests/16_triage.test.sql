begin;
\ir _helpers.psql
select plan(23);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('worker@example.test') as worker \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset
select tests.add_member(:'ws', :'worker', 'worker');

select tests.as_user(:'alice');
select throws_ok(
  $$select api_v1.save_pipeline('{"name": "Bad", "kind": "outreach", "stages": [{"key": "new", "is_automatic": "yes"}]}')$$,
  '22023', 'invalid_stage_automatic', 'is_automatic must be a boolean'
);
select api_v1.save_pipeline('{"name": "Out", "kind": "outreach", "stages": [
  {"key": "new"},
  {"key": "strong", "is_automatic": true},
  {"key": "needs_check", "is_automatic": true},
  {"key": "qualified"},
  {"key": "dead", "kind": "lost", "is_automatic": true}
]}') as p_out \gset
select is(
  (select array_agg(key order by position) from api_v1.stages where pipeline_id = :'p_out' and is_automatic),
  array['strong', 'needs_check', 'dead'],
  'stages can be marked automatic'
);
select throws_ok(
  $$select api_v1.define_field('company', 'crawl_status', 'Crawl status', 'text')$$,
  '22023', 'field_key_reserved', 'crawl_status is computed, so no field may take its key'
);
select throws_ok(
  $$select api_v1.define_field('contact', 'crawl_status', 'Crawl status', 'text')$$,
  '22023', 'field_key_reserved', 'not even a contact field, since rules read contact data too'
);
select throws_ok(
  $$select api_v1.define_field('enrollment', 'crawl_status', 'Crawl status', 'text')$$,
  '22023', 'field_key_reserved', 'nor an enrollment field'
);
select lives_ok(
  $$select api_v1.save_pipeline('{"name": "Nulls", "kind": "outreach", "stages": [{"key": "new", "is_automatic": null}]}')$$,
  'a null is_automatic means not automatic'
);

select api_v1.save_mail_account('gmail', 'me@agency.test') as account \gset
select api_v1.save_sender_identity(jsonb_build_object('mail_account_id', :'account', 'email', 'me@agency.test')) as sender \gset
select api_v1.create_campaign(jsonb_build_object('name', 'C', 'pipeline_id', :'p_out', 'sender_identity_id', :'sender')) as camp \gset
select api_v1.save_qualification_rules(:'camp', '[
  {"condition": {"field": "crawl_status", "op": "in", "value": ["failed", "empty"]}, "stage_key": "dead", "outcome_reason": "no pages / blocked"},
  {"condition": {"all": [{"field": "crawl_status", "op": "eq", "value": "done"}, {"field": "tax_no", "op": "exists"}, {"field": "reg_no", "op": "exists"}]}, "stage_key": "strong"},
  {"condition": {"field": "crawl_status", "op": "eq", "value": "done"}, "stage_key": "needs_check", "outcome_reason": "missing data"}
]');

select api_v1.save_enricher('{"kind": "registry", "name": "Registry", "config": {"provider": "registry_plugin"}, "trigger": "after_crawl", "writes": ["legal_name"]}');
select api_v1.upsert_company('{"name": "A", "country": "HU", "tax_no": "111"}', '[{"kind": "domain", "url": "a.test"}]') as co \gset
select api_v1.enroll(:'camp', array[:'co']::uuid[]) as enr \gset
select results_eq(
  format($$select stage_key, crawl_status, latest_jobs #>> '{crawl,status}' from api_v1.campaign_board where id = %L$$, :'enr'),
  $$values ('new'::text, null::text, 'queued'::text)$$,
  'an uncrawled lead stays in the first stage and the board shows its queued crawl'
);

select tests.as_user(:'worker');
select id as job1 from api_v1.claim_jobs(array['crawl'], 1, 'w1') \gset
select api_v1.save_crawl_run(:'job1', 'w1', jsonb_build_object('status', 'failed', 'error', 'blocked_by_signal: Blocked', 'finished_at', now() - interval '1 day'));
select api_v1.complete_job(:'job1', 'w1', '{}');
select tests.as_user(:'alice');
select results_eq(
  format($$select stage_key, outcome_reason, crawl_status, crawl_error, stage_is_automatic from api_v1.campaign_board where id = %L$$, :'enr'),
  $$values ('dead'::text, 'no pages / blocked'::text, 'failed'::text, 'blocked_by_signal: Blocked'::text, true)$$,
  'a failed crawl re-runs the rules, and rules can read the crawl status'
);
select is(
  (select payload ->> 'to_stage_key' from api_v1.timeline where enrollment_id = :'enr' and type = 'enrollment.stage_changed'),
  'dead', 'the rule move is logged'
);
select is((select count(*)::int from api_v1.jobs where kind = 'registry'), 0, 'a failed crawl queues no enrichers');

select api_v1.set_fields('company', :'co', '{"reg_no": "01-09-111111"}');
select is(api_v1.queue_crawl(array[:'co']::uuid[]), 1, 're-crawl queued');
select tests.as_user(:'worker');
select id as job2 from api_v1.claim_jobs(array['crawl'], 1, 'w1') \gset
select api_v1.save_crawl_run(:'job2', 'w1', jsonb_build_object('status', 'done', 'raw_path', :'ws' || '/' || :'job2' || '/pages.jsonl.gz', 'raw_bytes', 10));
select api_v1.complete_job(:'job2', 'w1', '{}');
select tests.as_user(:'alice');
select results_eq(
  format($$select stage_key, outcome_reason, crawl_status, latest_jobs #>> '{crawl,status}' from api_v1.campaign_board where id = %L$$, :'enr'),
  $$values ('strong'::text, null::text, 'done'::text, 'done'::text)$$,
  'a lead in an automatic stage (even a lost one) is sorted again when new data arrives'
);
select is((select count(*)::int from api_v1.jobs where kind = 'registry'), 1, 'a done crawl queues the enrichers');
select results_eq(
  format($$select e.value ->> 'name', e.value ->> 'kind', e.value ->> 'status', b.latest_jobs ? 'registry'
           from api_v1.campaign_board b, jsonb_each(b.latest_enrichments) e where b.id = %L$$, :'enr'),
  $$values ('Registry'::text, 'registry'::text, 'queued'::text, false)$$,
  'enricher jobs are listed per enricher, by name, not among the job kinds'
);
select is((select latest_crawl ->> 'status' from api_v1.company_detail where id = :'co'), 'done', 'the company page shows the same latest crawl as the board');

select api_v1.set_fields('company', :'co', '{"reg_no": null}');
select tests.as_admin();
select private.requalify_company(:'ws', :'co');
select tests.as_user(:'alice');
select is((select stage_key from api_v1.campaign_board where id = :'enr'), 'needs_check', 'from one automatic stage to another');

select api_v1.move_stage(:'enr', 'qualified');
select api_v1.set_fields('company', :'co', '{"reg_no": "01-09-111111"}');
select tests.as_admin();
select private.requalify_company(:'ws', :'co');
select tests.as_user(:'alice');
select is((select stage_key from api_v1.campaign_board where id = :'enr'), 'qualified', 'rules never touch a lead you moved to a normal stage');

select api_v1.save_pipeline(jsonb_build_object('id', :'p_out', 'stages', '[
  {"key": "new"}, {"key": "strong"}, {"key": "needs_check"}, {"key": "qualified"}, {"key": "dead", "kind": "lost"}
]'::jsonb));
select is((select count(*)::int from api_v1.stages where pipeline_id = :'p_out' and is_automatic), 0, 're-saving a pipeline without the flag clears it');

select api_v1.upsert_company('{"name": "B"}', '[{"kind": "domain", "url": "b.test"}]') as co_b \gset
select api_v1.enroll(:'camp', array[:'co_b']::uuid[]) as enr_b \gset
select tests.as_user(:'worker');
select id as job3 from api_v1.claim_jobs(array['crawl'], 1, 'w1') \gset
select api_v1.save_crawl_run(:'job3', 'w1', '{"status": "empty"}');
select api_v1.fail_job(:'job3', 'w1', 'no pages', false);
select tests.as_user(:'alice');
select results_eq(
  format($$select stage_key, crawl_status, latest_jobs #>> '{crawl,status}', latest_jobs #>> '{crawl,last_error}' from api_v1.campaign_board where id = %L$$, :'enr_b'),
  $$values ('dead'::text, 'empty'::text, 'failed'::text, 'no pages'::text)$$,
  'an empty crawl counts for the rules, and the board shows the failed job with its reason'
);
select is((select stage_key from api_v1.campaign_board where id = :'enr'), 'qualified', 'other leads are untouched');
select is(
  (select jsonb_object_keys(latest_jobs) from api_v1.campaign_board where id = :'enr_b'),
  'crawl', 'latest_jobs holds one entry per job kind'
);
select ok(
  (select company_attributes ? 'crawl_status' from api_v1.campaign_board where id = :'enr_b') is false,
  'crawl_status is computed for rules, never stored as a field'
);

select tests.as_user(:'alice');
select api_v1.define_field('company', 'profile', 'Profile', 'text');
select api_v1.save_enricher('{"kind": "ai_prompt", "name": "AI one", "config": {"provider": "llm"}, "writes": ["profile"]}') as ai_one \gset
select api_v1.save_enricher('{"kind": "ai_prompt", "name": "AI two", "config": {"provider": "llm"}, "writes": ["profile"]}') as ai_two \gset
select api_v1.run_enricher(:'ai_one', array[:'co']::uuid[]);
select api_v1.run_enricher(:'ai_two', array[:'co']::uuid[]);
select tests.as_user(:'worker');
select id as ai_job from api_v1.claim_jobs(array['enrich'], 1, 'w1') \gset
select api_v1.fail_job(:'ai_job', 'w1', 'llm_timeout', false);
select tests.as_user(:'alice');
select results_eq(
  format($$select array_agg(e.value ->> 'name' order by e.value ->> 'name'),
                  array_agg(e.value ->> 'status' || ':' || coalesce(e.value ->> 'last_error', '') order by e.value ->> 'status'),
                  bool_and(e.value ->> 'kind' = 'ai_prompt'), bool_or(b.latest_jobs ? 'enrich')
           from api_v1.campaign_board b, jsonb_each(b.latest_enrichments) e
           where b.id = %L and e.value ->> 'kind' = 'ai_prompt'$$, :'enr'),
  $$values (array['AI one', 'AI two'], array['failed:llm_timeout', 'queued:'], true, false)$$,
  'two AI prompts each keep their own status, so one cannot hide the other''s failure'
);

select * from finish();
rollback;
