begin;
\ir _helpers.psql
select plan(8);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('worker@example.test') as worker \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset
select tests.add_member(:'ws', :'worker', 'worker');

select tests.as_user(:'alice');
select api_v1.save_scrape_profile('{"name": "default"}');
select api_v1.upsert_company('{"name": "A"}', '[{"kind": "domain", "url": "a.test"}]') as co \gset
select api_v1.queue_crawl(array[:'co']::uuid[]);

select tests.as_admin();
update core.jobs set max_attempts = 1 where kind = 'crawl';

select tests.as_user(:'worker');
select id as job from api_v1.claim_jobs(array['crawl'], 1, 'w1:a') \gset
select throws_ok(format($$select api_v1.release_job(%L, 'w1:b')$$, :'job'), '42501', 'lease_lost', 'only the holder releases a job');
select is(api_v1.release_job(:'job', 'w1:a'), 'queued', 'a worker shutting down hands its job back');

select tests.as_admin();
select results_eq(
  format($$select status, attempts, last_error, locked_by, run_after <= now() from core.jobs where id = %L$$, :'job'),
  $$values ('queued'::text, 0, 'worker_shutdown'::text, null::text, true)$$,
  'at once, without spending an attempt, even at max attempts'
);

select tests.as_user(:'worker');
select is((select id from api_v1.claim_jobs(array['crawl'], 1, 'w2:a')), :'job'::uuid, 'another worker picks it up');
select throws_ok(format($$select api_v1.release_job(%L, 'w1:a')$$, :'job'), '42501', 'lease_lost', 'the old holder cannot release it again');
select tests.as_admin();
select is((select count(*)::int from core.activities where type = 'job.dead'), 0, 'a released job is never dead');

select ok(private.release_delay('send') >= interval '1 minute', 'a released send waits a little, so the mailbox can index a mail that may already be out');
select is(private.release_delay('crawl'), interval '0', 'other kinds are requeued at once');
select * from finish();
rollback;
