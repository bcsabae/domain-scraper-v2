begin;
\ir _helpers.psql
select plan(20);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('worker@example.test') as worker \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset
select tests.add_member(:'ws', :'worker', 'worker');

select tests.as_user(:'alice');
select api_v1.define_field('company', 'engine', 'Engine', 'text');
select api_v1.save_signal('{"name": "Blocked", "field_key": "blocked", "kind": "contains", "value": "wall", "fails_run": true}');
select lives_ok(
  $$select api_v1.save_scrape_profile('{"name": "default", "config": {"crawl": {"request_delay_ms": [100, 200]}, "facts": {"tax_no": "company_info.tax_number", "engine": "webshop_engine"}}}')$$,
  'a profile maps extracts to core and defined fields'
);
select throws_ok(
  $$select api_v1.save_scrape_profile('{"name": "typo", "is_default": false, "config": {"facts": {"tax_number": "company_info.tax_number"}}}')$$,
  '22023', 'unknown_field', 'a fact mapping must name a defined company field'
);
select throws_ok(
  $$select api_v1.save_scrape_profile('{"name": "slow", "is_default": false, "config": {"crawl": {"request_delay_ms": [800, 300]}}}')$$,
  '22023', 'invalid_profile_config', 'the delay range must be ordered'
);
select throws_ok(
  $$select api_v1.save_scrape_profile('{"name": "odd", "is_default": false, "config": {"crawl": {"fetch_strategy": "curl"}}}')$$,
  '22023', 'invalid_profile_config', 'only known fetch strategies'
);
select throws_ok(
  $$select api_v1.save_scrape_profile('{"name": "odd", "is_default": false, "config": {"crawl": {"page_load_wait": "forever"}}}')$$,
  '22023', 'invalid_profile_config', 'only known page load waits'
);
select throws_ok(
  $$select api_v1.save_scrape_profile('{"name": "bad", "is_default": false, "config": {"facts": {"tax_no": 1}}}')$$,
  '22023', 'invalid_profile_config', 'a fact mapping names an extract path'
);
select throws_ok(
  $$select api_v1.save_scrape_profile('{"name": "odd", "is_default": false, "config": {"crawl": {"playwright_browser": "firefox"}}}')$$,
  '22023', 'invalid_profile_config', 'only chromium (the network guard is built for it)'
);
select throws_ok(
  $$select api_v1.save_scrape_profile('{"name": "odd", "is_default": false, "config": {"crawl": {"screenshots": ["home page"]}}}')$$,
  '22023', 'invalid_profile_config', 'screenshot kinds are file-name safe'
);
select throws_ok(
  $$select api_v1.save_scrape_profile('{"name": "odd", "is_default": false, "config": {"crawl": {"max_pages": 5, "preferred_budget": 5}}}')$$,
  '22023', 'invalid_profile_config', 'the preferred budget leaves room for other pages'
);

select api_v1.upsert_company('{"name": "A"}', '[{"kind": "domain", "url": "a.test"}]') as co \gset
select api_v1.queue_crawl(array[:'co']::uuid[]);
select api_v1.upsert_company('{"name": "B"}', '[{"kind": "domain", "url": "b.test"}]') as co_b \gset
select api_v1.queue_crawl(array[:'co_b']::uuid[]);

select tests.as_user(:'worker');
select count(*) from api_v1.claim_jobs(array['crawl'], 2, 'w1');
select tests.as_admin();
select id as job from core.jobs where kind = 'crawl' and company_id = :'co' \gset
select id as job_b from core.jobs where kind = 'crawl' and company_id = :'co_b' \gset
select tests.as_user(:'worker');

select throws_ok(
  format($$select api_v1.save_crawl_run(%L, 'w1', '{"status": "done", "raw_path": "/tmp/pages.jsonl.gz"}')$$, :'job'),
  '22023', 'invalid_raw_path', 'raw_path must be the job''s object name'
);
select throws_ok(
  format($$select api_v1.save_crawl_run(%L, 'w1', %L)$$, :'job', jsonb_build_object('status', 'done', 'raw_path', :'ws' || '/' || :'job_b' || '/pages.jsonl.gz')),
  '22023', 'invalid_raw_path', 'not another job''s file'
);
select throws_ok(
  format($$select api_v1.save_crawl_run(%L, 'w1', %L)$$, :'job', jsonb_build_object('status', 'done', 'screenshots',
    jsonb_build_array(jsonb_build_object('url', 'https://a.test/', 'kind', 'home', 'path', :'ws' || '/' || :'job' || '/screenshot-home.jpg', 'w', 1280, 'h', 800)))),
  '22023', 'invalid_screenshots', 'a screenshot is stored at <kind>.jpg'
);
select throws_ok(
  format($$select api_v1.save_crawl_run(%L, 'w1', %L)$$, :'job', jsonb_build_object('status', 'done', 'screenshots',
    jsonb_build_array(jsonb_build_object('url', 'https://a.test/', 'kind', 'home', 'path', :'ws' || '/' || :'job' || '/home.jpg', 'w', '1280', 'h', 800)))),
  '22023', 'invalid_screenshots', 'with integer sizes'
);
select lives_ok(
  format($$select api_v1.save_crawl_run(%L, 'w1', '{"status": "failed", "error": "run_deadline_exceeded", "raw_path": null, "raw_bytes": null, "screenshots": []}')$$, :'job_b'),
  'a failed run without files is accepted'
);
select throws_ok(
  format($$select api_v1.save_crawl_run(%L, 'w1', '{"status": "failed"}')$$, :'job'),
  '22023', 'crawl_error_required', 'a failed run says why'
);
select throws_ok(
  format($$select api_v1.save_crawl_run(%L, 'w1', '{"status": "done", "facts": {"nope": 1}}')$$, :'job'),
  '22023', 'unknown_field', 'facts must be defined fields'
);

select api_v1.save_crawl_run(:'job', 'w1', jsonb_build_object(
  'status', 'failed', 'error', 'blocked_by_signal: Blocked',
  'signals', '{"Blocked": true}'::jsonb, 'facts', '{"engine": "custom"}'::jsonb, 'extracts', '{"contacts": [{"email": "a@a.test"}]}'::jsonb,
  'raw_path', :'ws' || '/' || :'job' || '/pages.jsonl.gz', 'raw_bytes', 10,
  'screenshots', jsonb_build_array(jsonb_build_object('url', 'https://a.test/', 'kind', 'home', 'path', :'ws' || '/' || :'job' || '/home.jpg', 'w', 1280, 'h', 800))
)) as run \gset

select tests.as_admin();
select is(
  (select file_size_limit from storage.buckets where id = 'crawls'), 50 * 1024 * 1024::bigint, 'crawl files are capped at 50 MiB'
);
select results_eq(
  format($$select status, signals, extracts -> 'contacts' -> 0 ->> 'email', screenshots -> 0 ->> 'kind' from core.crawl_runs where id = %L$$, :'run'),
  $$values ('failed'::text, '{"Blocked": true}'::jsonb, 'a@a.test'::text, 'home'::text)$$,
  'a blocked run keeps its signals, extracts and screenshots'
);
select is(
  (select count(*)::int from core.facts where company_id = :'co' and source = 'crawl'),
  0, 'but writes no facts'
);
select is(
  (select attributes ->> 'engine' from core.companies where id = :'co'),
  null, 'so the company is unchanged'
);

select * from finish();
rollback;
