begin;
\ir _helpers.psql
select plan(8);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('worker@example.test') as worker \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset
select tests.add_member(:'ws', :'worker', 'worker');
select set_config('storage.allow_delete_query', 'true', true);

select tests.as_user(:'alice');
select api_v1.save_scrape_profile('{"name": "default"}');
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
insert into storage.objects (bucket_id, name) values
  ('crawls', :'ws' || '/' || :'job' || '/pages.jsonl.gz'),
  ('crawls', :'ws' || '/' || :'job' || '/home.jpg'),
  ('crawls', :'ws' || '/' || :'job_b' || '/pages.jsonl.gz');
select api_v1.save_crawl_run(:'job', 'w1', jsonb_build_object(
  'status', 'done', 'raw_path', :'ws' || '/' || :'job' || '/pages.jsonl.gz',
  'screenshots', jsonb_build_array(jsonb_build_object('url', 'https://a.test/', 'kind', 'home', 'path', :'ws' || '/' || :'job' || '/home.jpg', 'w', 1280, 'h', 800))
));
select api_v1.complete_job(:'job', 'w1');
select is_empty(
  format($$delete from storage.objects where bucket_id = 'crawls' and name = %L returning name$$, :'ws' || '/' || :'job' || '/home.jpg'),
  'the worker cannot delete crawl files on its own'
);

select tests.as_user(:'alice');
select api_v1.erase_company(:'co');
set constraints all immediate;

select tests.as_admin();
select is(
  (select payload -> 'objects' from core.jobs where kind = 'purge'),
  jsonb_build_array(:'ws' || '/' || :'job' || '/pages.jsonl.gz', :'ws' || '/' || :'job' || '/home.jpg'),
  'erasing a company queues the removal of its crawl files'
);

select tests.as_user(:'worker');
select id as purge, payload from api_v1.claim_jobs(array['purge'], 1, 'w1') \gset
select is((:'payload'::jsonb) -> 'objects' ->> 0, :'ws' || '/' || :'job' || '/pages.jsonl.gz', 'the worker gets the object names');
select is_empty(
  format($$delete from storage.objects where bucket_id = 'crawls' and name = %L returning name$$, :'ws' || '/' || :'job_b' || '/pages.jsonl.gz'),
  'a purge job deletes only the files it lists'
);
select results_eq(
  format($$with d as (delete from storage.objects where bucket_id = 'crawls' and name like %L returning name) select name from d order by name$$, :'ws' || '/' || :'job' || '/%'),
  format($$values (%L), (%L)$$, :'ws' || '/' || :'job' || '/home.jpg', :'ws' || '/' || :'job' || '/pages.jsonl.gz'),
  'and may delete those'
) ;
select api_v1.complete_job(:'purge', 'w1', '{"deleted": 2}');

select tests.as_admin();
select is((select count(*)::int from storage.objects where bucket_id = 'crawls'), 1, 'only the other company''s file is left');
delete from core.workspaces where id = :'ws';
set constraints all immediate;
select is((select count(*)::int from core.jobs where kind = 'purge'), 0, 'deleting a workspace queues nothing (its folder is removed by hand)');
select pass('the workspace is deleted without errors');

select * from finish();
rollback;
