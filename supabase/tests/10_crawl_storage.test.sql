begin;
\ir _helpers.psql
select plan(19);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('worker@example.test') as worker \gset
select tests.create_user('bob@example.test') as bob \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset
select tests.create_workspace('Beta', :'bob') as ws_b \gset
select tests.add_member(:'ws', :'worker', 'worker');
select tests.create_user('bobworker@example.test') as bob_worker \gset
select tests.add_member(:'ws_b', :'bob_worker', 'worker');

select tests.as_user(:'alice');
select api_v1.save_scrape_profile('{"name": "default", "config": {"facts": {"tax_no": "company_info.tax_number"}}}') as prof \gset
select throws_ok(
  $$select api_v1.save_scrape_profile('{"name": "bad", "is_default": false, "config": {"facts": {"tax_no": 1}}}')$$,
  '22023', 'invalid_profile_config', 'a fact mapping must name an extract path'
);
select api_v1.upsert_company('{"name": "A"}', '[{"kind": "domain", "url": "a.test"}]') as co \gset
select api_v1.queue_crawl(array[:'co']::uuid[]);
select api_v1.upsert_company('{"name": "B"}', '[{"kind": "domain", "url": "b.test"}]') as co_queued \gset
select api_v1.queue_crawl(array[:'co_queued']::uuid[]);

select tests.as_user(:'worker');
select id as job from api_v1.claim_jobs(array['crawl'], 1, 'w1') \gset
select tests.as_admin();
select id as queued_job from core.jobs where kind = 'crawl' and status = 'queued' \gset

select ok((select not public from storage.buckets where id = 'crawls'), 'the crawl bucket is private');

select tests.as_user(:'worker');
select lives_ok(
  format($$insert into storage.objects (bucket_id, name) values ('crawls', %L)$$, :'ws' || '/' || :'job' || '/pages.jsonl.gz'),
  'the worker writes into the folder of a crawl job it runs'
);
select lives_ok(
  format($$update storage.objects set metadata = '{"size": 1}' where bucket_id = 'crawls' and name = %L$$, :'ws' || '/' || :'job' || '/pages.jsonl.gz'),
  'and may overwrite it (retries upsert)'
);
select throws_ok(
  format($$insert into storage.objects (bucket_id, name) values ('crawls', %L)$$, :'ws' || '/' || :'queued_job' || '/pages.jsonl.gz'),
  '42501', null, 'not into a job that is not running'
);
select throws_ok(
  format($$insert into storage.objects (bucket_id, name) values ('crawls', %L)$$, :'ws_b' || '/' || :'job' || '/pages.jsonl.gz'),
  '42501', null, 'not into another workspace'
);
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('crawls', 'not-a-uuid/x/pages.jsonl.gz')$$,
  '42501', null, 'not outside the workspace/job layout'
);
select throws_ok(
  format($$insert into storage.objects (bucket_id, name) values ('crawls', %L)$$, :'ws' || '/' || :'job' || '/a/b.jpg'),
  '42501', null, 'no deeper folders'
);
select throws_ok(
  format($$insert into storage.objects (bucket_id, name) values ('crawls', %L)$$, :'ws' || '/' || :'job' || '/run.exe.jpg'),
  '42501', null, 'only pages.jsonl.gz and <kind>.jpg'
);
select tests.as_admin();
select private.enqueue_job(:'ws', 'webhook', 'storage-test', p_payload => '{}') as webhook_job \gset
update core.jobs set status = 'running', locked_by = 'w1', locked_until = now() + interval '5 minutes' where id = :'webhook_job';
select tests.as_user(:'worker');
select throws_ok(
  format($$insert into storage.objects (bucket_id, name) values ('crawls', %L)$$, :'ws' || '/' || :'webhook_job' || '/home.jpg'),
  '42501', null, 'only crawl jobs have a folder'
);
select tests.as_user(:'bob_worker');
select throws_ok(
  format($$insert into storage.objects (bucket_id, name) values ('crawls', %L)$$, :'ws' || '/' || :'job' || '/home.jpg'),
  '42501', null, 'another workspace''s worker cannot write into this job'
);
select tests.as_user(:'worker');
select is((select count(*)::int from storage.objects where bucket_id = 'crawls'), 1, 'the worker reads its own workspace''s crawl files');

select tests.as_user(:'alice');
select is((select count(*)::int from storage.objects where bucket_id = 'crawls'), 1, 'members read their workspace''s crawl files');
select throws_ok(
  format($$insert into storage.objects (bucket_id, name) values ('crawls', %L)$$, :'ws' || '/' || :'job' || '/home.jpg'),
  '42501', null, 'members cannot write crawl files'
);

select tests.as_user(:'bob');
select is((select count(*)::int from storage.objects where bucket_id = 'crawls'), 0, 'other workspaces see nothing');

select tests.as_anon();
select is((select count(*)::int from storage.objects where bucket_id = 'crawls'), 0, 'anonymous callers see nothing');

select tests.as_user(:'worker');
select api_v1.complete_job(:'job', 'w1');
select throws_ok(
  format($$insert into storage.objects (bucket_id, name) values ('crawls', %L)$$, :'ws' || '/' || :'job' || '/home.jpg'),
  '42501', null, 'a finished job''s folder is closed'
);
select is_empty(
  format($$update storage.objects set metadata = '{"size": 2}' where bucket_id = 'crawls' and name = %L returning name$$, :'ws' || '/' || :'job' || '/pages.jsonl.gz'),
  'and its files can no longer be changed'
);

select tests.as_admin();
select is((select metadata from storage.objects where bucket_id = 'crawls'), '{"size": 1}'::jsonb, 'the stored file is unchanged');

select * from finish();
rollback;
