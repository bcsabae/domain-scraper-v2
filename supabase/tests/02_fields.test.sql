begin;
\ir _helpers.psql
select plan(63);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('bob@example.test') as bob \gset
select tests.create_user('worker@example.test') as worker \gset
select tests.create_workspace('Alpha', :'alice') as ws_a \gset
select tests.create_workspace('Beta', :'bob') as ws_b \gset
select tests.add_member(:'ws_a', :'worker', 'worker');

select tests.company(:'ws_b') as co_b \gset
select tests.campaign(:'ws_a') as camp1 \gset
select tests.campaign(:'ws_a') as camp2 \gset
select tests.campaign(:'ws_b') as camp_b \gset
select tests.pipeline(:'ws_a', 'sales') as p_sales \gset

create function pg_temp.latest_fact(p_subject uuid, p_key text, p_source text)
returns uuid language sql as $$
  select id from core.facts
  where coalesce(company_id, contact_id, enrollment_id, deal_id) = p_subject and field_key = p_key and source = p_source
  order by seq desc limit 1
$$;
grant execute on function pg_temp.latest_fact(uuid, text, text) to authenticated;

select tests.as_user(:'alice');

select lives_ok($$select api_v1.define_field('company', 'has_webshop', 'Has webshop', 'boolean')$$, 'a boolean field');
select lives_ok($$select api_v1.define_field('company', 'employees', 'Employees', 'number')$$, 'a number field');
select lives_ok($$select api_v1.define_field('company', 'founded', 'Founded', 'date')$$, 'a date field');
select lives_ok($$select api_v1.define_field('company', 'engine', 'Engine', 'select', '{"choices": ["one", "two"]}')$$, 'a select field');
select lives_ok($$select api_v1.define_field('company', 'site', 'Site', 'url')$$, 'a url field');
select lives_ok($$select api_v1.define_field('company', 'brand_name', 'Brand name', 'text')$$, 'a text field');
select lives_ok($$select api_v1.define_field('contact', 'seniority', 'Seniority', 'text')$$, 'a contact field');
select lives_ok($$select api_v1.define_field('deal', 'product', 'Product', 'text')$$, 'a deal field');

select throws_ok($$select api_v1.define_field('company', 'name', 'Name', 'text')$$, '22023', 'field_key_reserved', 'core column keys are reserved');
select throws_ok($$select api_v1.define_field('company', 'engine', 'Engine 2', 'text')$$, '22023', 'field_key_taken', 'a key is unique per entity');
select throws_ok($$select api_v1.define_field('planet', 'x', 'X', 'text')$$, '22023', 'unknown_entity', 'unknown entities are rejected');
select throws_ok($$select api_v1.define_field('company', 'Bad-Key', 'X', 'text')$$, '22023', 'invalid_field_key', 'keys are snake_case');
select throws_ok($$select api_v1.define_field('company', 'x', ' ', 'text')$$, '22023', 'invalid_label', 'a label is required');
select throws_ok($$select api_v1.define_field('company', 'x', 'X', 'colour')$$, '22023', 'invalid_field_type', 'unknown types are rejected');
select throws_ok($$select api_v1.define_field('company', 'x', 'X', 'select')$$, '22023', 'invalid_field_options', 'a select field needs choices');
select throws_ok(format($$select api_v1.define_field('company', 'x', 'X', 'text', '{}', %L)$$, :'camp1'), '22023', 'campaign_scope_enrollment_only', 'only enrollment fields are campaign scoped');
select throws_ok(format($$select api_v1.define_field('enrollment', 'x', 'X', 'text', '{}', %L)$$, :'camp_b'), 'P0002', 'campaign_not_found', 'another workspace''s campaign is not found');

select lives_ok(format($$select api_v1.define_field('enrollment', 'verdict', 'Verdict', 'text', '{}', %L)$$, :'camp1'), 'a campaign defines its own enrollment field');
select lives_ok(format($$select api_v1.define_field('enrollment', 'verdict', 'Verdict', 'number', '{}', %L)$$, :'camp2'), 'another campaign may reuse the key');
select throws_ok($$select api_v1.define_field('enrollment', 'verdict', 'Verdict', 'text')$$, '22023', 'field_key_taken', 'a workspace-wide enrollment field cannot shadow a campaign one');

select tests.as_admin();
select tests.company(:'ws_a') as co \gset
select tests.contact(:'ws_a', :'co') as ct \gset
select tests.enroll(:'camp1', :'co') as enr1 \gset
select tests.enroll(:'camp2', :'co') as enr2 \gset
select tests.allow_direct_writes();
insert into core.deals (workspace_id, company_id, pipeline_id, stage_id, name) values (:'ws_a', :'co', :'p_sales', tests.stage(:'p_sales', 'new'), 'D') returning id as deal \gset
select set_config('crm.projecting', '', true);
select tests.as_user(:'alice');

select lives_ok(format($$select api_v1.set_fields('company', %L, '{"brand_name": "Crawled"}', 'crawl')$$, :'co'), 'a crawl value is stored');
select is((select attributes ->> 'brand_name' from core.companies where id = :'co'), 'Crawled', 'the only value is projected');
select api_v1.set_fields('company', :'co', '{"brand_name": "Crawled again"}', 'crawl');
select is((select attributes ->> 'brand_name' from core.companies where id = :'co'), 'Crawled again', 'between equal sources the latest observation wins, even in one transaction');

select api_v1.set_fields('company', :'co', '{"brand_name": "Typed"}', 'manual');
select api_v1.set_fields('company', :'co', '{"brand_name": "Crawled third"}', 'crawl');
select is((select attributes ->> 'brand_name' from core.companies where id = :'co'), 'Typed', 'a manual value survives a later crawl value');

select api_v1.set_fields('company', :'co', '{"brand_name": "AI"}', 'ai');
select api_v1.set_fields('company', :'co', '{"brand_name": "Registry"}', 'registry');
select api_v1.set_fields('company', :'co', '{"brand_name": "Derived"}', 'derived');
select api_v1.retract_fact(pg_temp.latest_fact(:'co', 'brand_name', 'ai'));
select is((select attributes ->> 'brand_name' from core.companies where id = :'co'), 'Typed', 'retracting a losing value leaves the winner');
select api_v1.retract_fact(pg_temp.latest_fact(:'co', 'brand_name', 'manual'));
select is((select attributes ->> 'brand_name' from core.companies where id = :'co'), 'Derived', 'retracting manual falls back to derived');
select api_v1.retract_fact(pg_temp.latest_fact(:'co', 'brand_name', 'derived'));
select is((select attributes ->> 'brand_name' from core.companies where id = :'co'), 'Registry', 'then registry beats crawl');
select lives_ok(format($$select api_v1.retract_fact(%L)$$, pg_temp.latest_fact(:'co', 'brand_name', 'derived')), 'retracting twice is harmless');

select api_v1.set_fields('company', :'co', '{"brand_name": null}', 'manual');
select ok(not (select attributes ? 'brand_name' from core.companies where id = :'co'), 'a manual null empties the field over every lower source');

select api_v1.set_fields('company', :'co', '{"name": "Acme Kft", "tax_no": "12345678"}', 'registry');
select results_eq(format($$select name, tax_no from core.companies where id = %L$$, :'co'), $$values ('Acme Kft'::text, '12345678'::text)$$, 'core columns follow their facts');
select api_v1.set_fields('company', :'co', '{"name": "Acme"}', 'manual');
select api_v1.set_fields('company', :'co', '{"name": "Acme Webshop"}', 'crawl');
select is((select name from core.companies where id = :'co'), 'Acme', 'a manual name survives a crawl');
select ok(not (select attributes ? 'name' from core.companies where id = :'co'), 'core columns are not copied into attributes');
select api_v1.set_fields('company', :'co', '{"tax_no": null}', 'manual');
select is((select tax_no from core.companies where id = :'co'), null, 'a manual null empties a core column');
select api_v1.retract_fact(pg_temp.latest_fact(:'co', 'tax_no', 'manual'));
select api_v1.retract_fact(pg_temp.latest_fact(:'co', 'tax_no', 'registry'));
select is((select tax_no from core.companies where id = :'co'), null, 'a core column with no facts left is empty');

select api_v1.set_fields('contact', :'ct', '{"email": "Ann@Acme.test", "full_name": "Ann", "seniority": "lead"}', 'manual');
select results_eq(
  format($$select email::text, attributes ->> 'seniority' from core.contacts where id = %L$$, :'ct'),
  $$values ('Ann@Acme.test', 'lead')$$,
  'contact core columns and attributes follow facts'
);
select throws_ok(format($$select api_v1.set_fields('contact', %L, '{"email": "not an email"}', 'crawl')$$, :'ct'), '22023', 'invalid_field_value', 'an invalid email is rejected whatever its source');
select throws_ok(format($$select api_v1.set_fields('contact', %L, '{"phone_e164": "06 30 123"}')$$, :'ct'), '22023', 'invalid_field_value', 'phones must be E.164');
select throws_ok(format($$select api_v1.set_fields('company', %L, '{"tax_no": "  "}')$$, :'co'), '22023', 'invalid_field_value', 'blank text is rejected');
select lives_ok(format($$select api_v1.set_fields('deal', %L, '{"product": "sync"}')$$, :'deal'), 'deal fields are stored');
select is((select attributes ->> 'product' from core.deals where id = :'deal'), 'sync', 'and projected into the deal');

select lives_ok(format($$select api_v1.set_fields('enrollment', %L, '{"verdict": "strong"}')$$, :'enr1'), 'an enrollment uses its campaign''s field');
select throws_ok(format($$select api_v1.set_fields('enrollment', %L, '{"verdict": "strong"}')$$, :'enr2'), '22023', 'invalid_field_value', 'the other campaign''s type applies to its enrollments');

select throws_ok(format($$select api_v1.set_fields('company', %L, '{"nope": 1}')$$, :'co'), '22023', 'unknown_field', 'unknown keys are rejected');
select throws_ok(format($$select api_v1.set_fields('company', %L, '[1]')$$, :'co'), '22023', 'values_must_be_object', 'values must be an object');
select throws_ok(format($$select api_v1.set_fields('planet', %L, '{}')$$, :'co'), '22023', 'unknown_entity', 'unknown entities are rejected');
select throws_ok(format($$select api_v1.set_fields('company', %L, '{"employees": "ten"}')$$, :'co'), '22023', 'invalid_field_value', 'a number field refuses text');
select throws_ok(format($$select api_v1.set_fields('company', %L, '{"founded": "2026-02-30"}')$$, :'co'), '22023', 'invalid_field_value', 'a date field refuses an impossible date');
select throws_ok(format($$select api_v1.set_fields('company', %L, '{"engine": "three"}')$$, :'co'), '22023', 'invalid_field_value', 'a select field refuses other choices');
select throws_ok(format($$select api_v1.set_fields('company', %L, '{"site": "ftp://x"}')$$, :'co'), '22023', 'invalid_field_value', 'a url field needs http(s)');
select throws_ok(format($$select api_v1.set_fields('company', %L, '{"has_webshop": "yes"}')$$, :'co'), '22023', 'invalid_field_value', 'a boolean field needs a boolean');
select lives_ok(
  format($$select api_v1.set_fields('company', %L, '{"employees": 12, "founded": "2001-05-04", "engine": "two", "has_webshop": true, "site": "https://a.test"}')$$, :'co'),
  'typed values of every kind are accepted'
);
select throws_ok(format($$select api_v1.set_fields('company', %L, '{"brand_name": "x"}', 'gossip')$$, :'co'), '22023', 'unknown_source', 'unknown sources are rejected');
select throws_ok(format($$select api_v1.set_fields('company', %L, '{"brand_name": "x"}')$$, :'co_b'), 'P0002', 'company_not_found', 'another workspace''s company is not found');
select throws_ok(format($$select api_v1.retract_fact(%L)$$, gen_random_uuid()), 'P0002', 'fact_not_found', 'an unknown fact is not found');

select tests.as_admin();
select tests.company(:'ws_a', 'Taken') as co_taken \gset
select private.write_fact(:'ws_a', 'company', :'co_taken', 'tax_no', '"999"', 'manual');
select throws_ok(format($$select private.write_fact(%L, 'company', %L, 'tax_no', '"999"', 'manual')$$, :'ws_a', :'co'), '22023', 'value_taken', 'a duplicate tax number gets a stable code');
select tests.allow_direct_writes();
select tests.company(:'ws_a') as co_merged \gset
update core.companies set merged_into_id = :'co_taken' where id = :'co_merged';
select set_config('crm.projecting', '', true);
select throws_ok(format($$update core.companies set name = 'direct' where id = %L$$, :'co'), '42501', 'projection_owned', 'server code cannot write projected columns directly');
select throws_ok(format($$update core.contacts set attributes = '{"x": 1}' where id = %L$$, :'ct'), '42501', 'projection_owned', 'nor attributes');
select throws_ok(format($$update core.facts set value = '"x"' where id = %L$$, pg_temp.latest_fact(:'co', 'name', 'manual')), '22023', 'fact_immutable', 'facts are immutable');
delete from core.facts where id = pg_temp.latest_fact(:'co', 'name', 'manual');
select is((select name from core.companies where id = :'co'), 'Acme Kft', 'erasing a fact re-projects the field');

select tests.as_user(:'alice');
select throws_ok(format($$select api_v1.set_fields('company', %L, '{"brand_name": "x"}')$$, :'co_merged'), '22023', 'company_merged', 'a merged company takes no values');
select tests.as_user(:'worker');
select throws_ok(format($$select api_v1.set_fields('company', %L, '{"brand_name": "x"}')$$, :'co'), '42501', 'forbidden', 'a worker cannot set fields');
select throws_ok($$select api_v1.define_field('company', 'y', 'Y', 'text')$$, '42501', 'forbidden', 'a worker cannot define fields');
select tests.as_anon();
select throws_ok(format($$select api_v1.set_fields('company', %L, '{}')$$, :'co'), '42501', null, 'anon cannot call RPCs');

select * from finish();
rollback;
