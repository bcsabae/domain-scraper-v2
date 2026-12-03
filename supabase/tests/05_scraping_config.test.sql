begin;
\ir _helpers.psql
select plan(40);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('bob@example.test') as bob \gset
select tests.create_user('worker@example.test') as worker \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset
select tests.create_workspace('Beta', :'bob') as ws_b \gset
select tests.add_member(:'ws', :'worker', 'worker');

select tests.as_user(:'bob');
select api_v1.upsert_company('{"name": "Bob Co"}', '[{"kind": "domain", "url": "bob.test"}]') as co_b \gset

select tests.as_user(:'alice');
select api_v1.save_scrape_profile('{"name": "default", "config": {"crawl": {"max_pages": 30}}}') as prof_default \gset
select is((select is_default from api_v1.scrape_profiles where id = :'prof_default'), true, 'the first profile becomes the default');
select api_v1.save_scrape_profile(jsonb_build_object('name', 'deep', 'is_default', true, 'config', '{"crawl": {"max_depth": 4}}'::jsonb, 'secret_refs', jsonb_build_object('proxy_url', :'ws' || ':profile:proxy'))) as prof_deep \gset
select results_eq(
  $$select name, is_default from api_v1.scrape_profiles order by name$$,
  $$values ('deep'::text, true), ('default'::text, false)$$,
  'a new default takes over from the old one'
);
select is((select secret_names from api_v1.scrape_profiles where id = :'prof_deep'), array['proxy_url'], 'secret references are listed by name only');
select throws_ok($$select api_v1.save_scrape_profile('{"name": "bad", "config": {"crawl": {"max_page": 5}}}')$$, '22023', 'invalid_profile_config', 'profile configs are validated');

select api_v1.upsert_company('{"name": "A"}', '[{"kind": "domain", "url": "a.test"}, {"kind": "domain", "url": "a-shop.test"}]') as co_a \gset
select api_v1.upsert_company('{"name": "No site"}') as co_nosite \gset
select is(api_v1.queue_crawl(array[:'co_a', :'co_nosite']::uuid[]), 2, 'queue_crawl queues one crawl per website');
select is(api_v1.queue_crawl(array[:'co_a']::uuid[]), 0, 'queued crawls are not duplicated');
select is((select array_agg(distinct scrape_profile_id) from core.jobs where kind = 'crawl'), array[:'prof_deep'::uuid], 'crawls use the default profile when none is given');
select throws_ok(format($$select api_v1.queue_crawl(array[%L]::uuid[])$$, :'co_b'), 'P0002', 'company_not_found', 'another workspace''s company cannot be crawled');

select api_v1.save_enricher('{"kind": "registry", "name": "Registry", "config": {"provider": "registry_plugin"}, "condition": {"field": "tax_no", "op": "exists"}, "refresh_after": "30 days"}') as enr_registry \gset
select throws_ok($$select api_v1.save_enricher('{"kind": "ai_prompt", "name": "x", "config": {}}')$$, '22023', 'enricher_provider_required', 'an enricher names its provider');
select api_v1.set_fields('company', :'co_a', '{"tax_no": "123"}');
select is(api_v1.run_enricher(:'enr_registry', array[:'co_a', :'co_nosite']::uuid[]), 1, 'run_enricher skips companies that fail the condition');
select is((select kind from core.jobs where enricher_id = :'enr_registry'), 'registry', 'registry enrichers queue registry jobs');
select tests.as_admin();
update core.jobs set status = 'done' where enricher_id = :'enr_registry';
select tests.as_user(:'alice');
select is(api_v1.run_enricher(:'enr_registry', array[:'co_a']::uuid[]), 0, 'a recent result is not refreshed before refresh_after');
select api_v1.save_enricher(jsonb_build_object('id', :'enr_registry', 'enabled', false));
select throws_ok(format($$select api_v1.run_enricher(%L, array[%L]::uuid[])$$, :'enr_registry', :'co_a'), '22023', 'enricher_disabled', 'a disabled enricher does not run');

select throws_ok($$select api_v1.maps_search('builders', 'Budapest')$$, '22023', 'maps_enricher_missing', 'maps search needs a maps enricher');
select api_v1.save_enricher('{"kind": "maps", "name": "Maps", "config": {"provider": "maps_plugin"}}');
select lives_ok($$select api_v1.maps_search('builders', 'Budapest')$$, 'maps_search queues a search');
select is((select payload from core.jobs where payload ->> 'query' = 'builders'), '{"query": "builders", "location": "Budapest"}'::jsonb, 'with the query and location');
select throws_ok($$select api_v1.maps_search('builders', 'Budapest')$$, '22023', 'maps_search_already_queued', 'the same search is not queued twice');

select api_v1.save_signal('{"name": "Cart", "field_key": "has_cart", "kind": "contains_any", "value": ["cart", "kosar"]}') as sig \gset
select is(api_v1.save_signal('{"name": "Cart", "kind": "contains_any", "value": ["cart", "basket"]}'), :'sig'::uuid, 'saving a signal by name updates it, so a pack can be re-applied');
select is(api_v1.define_field('company', 'has_cart', 'Cart', 'boolean'), (select field_definition_id from core.signals where id = :'sig'), 'defining an identical field again returns it');
select results_eq(
  format($$select field_key, kind, target from api_v1.signals where id = %L$$, :'sig'),
  $$values ('has_cart'::text, 'contains_any'::text, 'text'::text)$$,
  'save_signal creates its boolean field'
);
select throws_ok($$select api_v1.save_signal('{"name": "Bad", "field_key": "bad_sig", "kind": "contains_any", "value": "cart"}')$$, '22023', 'invalid_signal', 'a contains_any signal needs a list');
select tests.as_admin();
insert into core.crawl_runs (workspace_id, presence_id, status, raw_path)
select :'ws', id, 'done', 'runs/' || id || '.jsonl.gz' from core.presences where company_id = :'co_a';
select tests.as_user(:'alice');
select is(api_v1.backfill_signal(:'sig'), 2, 'backfill_signal queues one job per stored crawl');

select api_v1.save_webhook('{"event": "manual", "url": "https://n8n.test/hook"}') as hook_manual \gset
select api_v1.save_webhook('{"event": "enrollment.stage_changed", "url": "https://n8n.test/stage"}') as hook_stage \gset
select throws_ok($$select api_v1.save_webhook('{"event": "company.exploded", "url": "https://n8n.test"}')$$, '22023', 'unknown_event', 'webhook events come from the contract');
select throws_ok($$select api_v1.save_webhook('{"event": "manual", "url": "http://n8n.example"}')$$, '22023', 'invalid_url', 'webhooks use https');
select throws_ok($$select api_v1.save_webhook('{"event": "manual", "url": "https://kong:8000/x"}')$$, '22023', 'invalid_url', 'webhooks cannot target internal hosts');
select throws_ok($$select api_v1.save_webhook('{"event": "manual", "url": "https://10.0.0.5/x"}')$$, '22023', 'invalid_url', 'nor IP addresses');
select lives_ok(format($$select api_v1.trigger_webhook(%L, jsonb_build_object('company_id', %L))$$, :'hook_manual', :'co_a'), 'trigger_webhook queues a delivery');
select throws_ok(format($$select api_v1.trigger_webhook(%L, jsonb_build_object('company_id', %L))$$, :'hook_stage', :'co_a'), '22023', 'webhook_not_manual', 'only manual webhooks have a button');
select is((select has_secret from api_v1.webhooks where id = :'hook_manual'), false, 'the webhook view shows whether a secret exists, not the secret');

select throws_ok($$select api_v1.save_pipeline('{"name": "P", "kind": "outreach", "stages": [{"key": "Bad Key"}]}')$$, '22023', 'invalid_stage_key', 'stage keys are validated');
select api_v1.save_pipeline('{"name": "Out", "kind": "outreach", "stages": [{"key": "new"}, {"key": "contacted"}]}') as p_out \gset
select api_v1.save_pipeline(jsonb_build_object('id', :'p_out', 'stages', jsonb_build_array(jsonb_build_object('key', 'contacted'), jsonb_build_object('key', 'new'))));
select is((select array_agg(key order by position) from api_v1.stages where pipeline_id = :'p_out'), array['contacted', 'new'], 'save_pipeline reorders stages');
select tests.as_admin();
select tests.sender(:'ws') as sender \gset
select tests.as_user(:'alice');
select api_v1.create_campaign(jsonb_build_object('name', 'C', 'pipeline_id', :'p_out', 'sender_identity_id', :'sender')) as camp \gset
select api_v1.enroll(:'camp', array[:'co_a']::uuid[]);
select throws_ok(format($$select api_v1.save_pipeline(jsonb_build_object('id', %L, 'stages', '[{"key": "new"}]'::jsonb))$$, :'p_out'), '22023', 'stage_in_use', 'a stage in use cannot be removed');

select api_v1.save_segment('{"name": "Has tax", "kind": "filter", "filter": {"field": "tax_no", "op": "exists"}}') as seg_filter \gset
select is((select array_agg(id) from api_v1.segment_companies(:'seg_filter')), array[:'co_a'::uuid], 'a filter segment lists matching companies');
select api_v1.save_segment('{"name": "Picked", "kind": "static"}') as seg_static \gset
select api_v1.add_to_segment(:'seg_static', array[:'co_nosite']::uuid[]);
select is((select array_agg(id) from api_v1.segment_companies(:'seg_static')), array[:'co_nosite'::uuid], 'a static segment lists its members');

select api_v1.define_field('company', 'engine', 'Engine', 'select', '{"choices": ["a"]}') as fd \gset
select lives_ok(format($$select api_v1.update_field(%L, 'Shop engine', '{"choices": ["a", "b"]}')$$, :'fd'), 'update_field changes label and options');
select throws_ok(format($$select api_v1.update_field(%L, null, '{"choices": []}')$$, :'fd'), '22023', 'invalid_field_options', 'but keeps them valid');

select is_empty(format($$select 1 from api_v1.companies where id = %L$$, :'co_b'), 'views do not show another workspace');
select is((select count(*)::int from api_v1.jobs), (select count(*)::int from core.jobs), 'the jobs view shows the workspace''s jobs');
select tests.as_user(:'worker');
select is_empty('select 1 from api_v1.companies', 'the worker reads nothing through views');
select tests.as_anon();
select throws_ok('select 1 from api_v1.companies', '42501', null, 'anon cannot read views');

select * from finish();
rollback;
