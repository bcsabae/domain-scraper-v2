begin;
\ir _helpers.psql
select plan(32);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('bob@example.test') as bob \gset
select tests.create_user('worker@example.test') as worker \gset
select tests.create_workspace('Alpha', :'alice') as ws_a \gset
select tests.create_workspace('Beta', :'bob') as ws_b \gset
select tests.add_member(:'ws_a', :'worker', 'worker');

insert into core.companies (workspace_id) values (:'ws_a') returning id as co \gset
insert into core.companies (workspace_id) values (:'ws_b') returning id as co_b \gset
insert into core.contacts (workspace_id, company_id) values (:'ws_a', :'co') returning id as ct \gset
select tests.campaign(:'ws_a') as camp1 \gset
select tests.campaign(:'ws_a') as camp2 \gset
select tests.enroll(:'camp1', :'co') as enr1 \gset
select tests.enroll(:'camp2', :'co') as enr2 \gset

select tests.as_user(:'alice');

select lives_ok($$select api_v1.define_field('company', 'has_webshop', 'Has webshop', 'boolean')$$, 'a member defines a boolean field');
select lives_ok($$select api_v1.define_field('company', 'employees', 'Employees', 'number')$$, 'a number field');
select lives_ok($$select api_v1.define_field('company', 'founded', 'Founded', 'date')$$, 'a date field');
select lives_ok($$select api_v1.define_field('company', 'engine', 'Engine', 'select', '{"choices": ["shopify", "unas"]}')$$, 'a select field');
select lives_ok($$select api_v1.define_field('company', 'site', 'Site', 'url')$$, 'a url field');
select lives_ok($$select api_v1.define_field('company', 'brand_name', 'Brand name', 'text')$$, 'a text field');

select throws_ok($$select api_v1.define_field('company', 'name', 'Name', 'text')$$, '22023', 'field_key_reserved', 'core column keys are reserved');
select throws_ok($$select api_v1.define_field('company', 'engine', 'Engine 2', 'text')$$, '22023', 'field_key_taken', 'a key is unique per entity');
select throws_ok($$select api_v1.define_field('planet', 'x', 'X', 'text')$$, '22023', 'unknown_entity', 'unknown entities are rejected');

select lives_ok(format($$select api_v1.set_fields('company', %L, '{"brand_name": "Crawled"}', 'crawl')$$, :'co'), 'a crawl value is stored');
select is((select attributes ->> 'brand_name' from core.companies where id = :'co'), 'Crawled', 'the only value is projected');

select api_v1.set_fields('company', :'co', '{"brand_name": "Typed"}', 'manual');
select api_v1.set_fields('company', :'co', '{"brand_name": "Crawled again"}', 'crawl');
select is((select attributes ->> 'brand_name' from core.companies where id = :'co'), 'Typed', 'a manual value survives a later crawl value');

select api_v1.set_fields('company', :'co', '{"brand_name": "AI"}', 'ai');
select api_v1.set_fields('company', :'co', '{"brand_name": "Registry"}', 'registry');
select api_v1.set_fields('company', :'co', '{"brand_name": "Derived"}', 'derived');

select id as manual_fact from core.facts where company_id = :'co' and source = 'manual' \gset
select api_v1.retract_fact(:'manual_fact');
select is((select attributes ->> 'brand_name' from core.companies where id = :'co'), 'Derived', 'retracting manual falls back to derived');
select id as derived_fact from core.facts where company_id = :'co' and source = 'derived' \gset
select api_v1.retract_fact(:'derived_fact');
select is((select attributes ->> 'brand_name' from core.companies where id = :'co'), 'Registry', 'then registry beats ai and crawl');

select api_v1.set_fields('company', :'co', '{"brand_name": null}', 'manual');
select ok(not (select attributes ? 'brand_name' from core.companies where id = :'co'), 'a manual null empties the field over every lower source');

select api_v1.set_fields('company', :'co', '{"name": "Acme Kft", "tax_no": "12345678"}', 'registry');
select results_eq(
  format($$select name, tax_no from core.companies where id = %L$$, :'co'),
  $$values ('Acme Kft'::text, '12345678'::text)$$,
  'core columns follow their facts'
);
select api_v1.set_fields('company', :'co', '{"name": "Acme"}', 'manual');
select api_v1.set_fields('company', :'co', '{"name": "Acme Webshop"}', 'crawl');
select is((select name from core.companies where id = :'co'), 'Acme', 'a manual name survives a crawl');
select ok(not (select attributes ? 'name' from core.companies where id = :'co'), 'core columns are not copied into attributes');

select api_v1.set_fields('contact', :'ct', '{"email": "Ann@Acme.test", "full_name": "Ann"}', 'manual');
select is((select email::text from core.contacts where id = :'ct'), 'Ann@Acme.test', 'contact core columns follow facts');

select throws_ok(format($$select api_v1.set_fields('company', %L, '{"nope": 1}')$$, :'co'), '22023', 'unknown_field', 'unknown keys are rejected');
select throws_ok(format($$select api_v1.set_fields('company', %L, '{"employees": "ten"}')$$, :'co'), '22023', 'invalid_field_value', 'a number field refuses text');
select throws_ok(format($$select api_v1.set_fields('company', %L, '{"founded": "2026-02-30"}')$$, :'co'), '22023', 'invalid_field_value', 'a date field refuses an impossible date');
select throws_ok(format($$select api_v1.set_fields('company', %L, '{"engine": "wix"}')$$, :'co'), '22023', 'invalid_field_value', 'a select field refuses other choices');
select lives_ok(
  format($$select api_v1.set_fields('company', %L, '{"employees": 12, "founded": "2001-05-04", "engine": "unas", "has_webshop": true, "site": "https://a.test"}')$$, :'co'),
  'typed values of every kind are accepted'
);
select throws_ok(format($$select api_v1.set_fields('company', %L, '{"brand_name": "x"}', 'gossip')$$, :'co'), '22023', 'unknown_source', 'unknown sources are rejected');
select throws_ok(format($$select api_v1.set_fields('company', %L, '{"brand_name": "x"}')$$, :'co_b'), 'P0002', 'company_not_found', 'another workspace''s company is not found');

select lives_ok(format($$select api_v1.define_field('enrollment', 'verdict', 'Verdict', 'text', '{}', %L)$$, :'camp1'), 'a campaign defines its own enrollment field');
select lives_ok(format($$select api_v1.define_field('enrollment', 'verdict', 'Verdict', 'number', '{}', %L)$$, :'camp2'), 'another campaign may reuse the key');
select lives_ok(format($$select api_v1.set_fields('enrollment', %L, '{"verdict": "strong"}')$$, :'enr1'), 'the enrollment uses its campaign''s field');
select throws_ok(format($$select api_v1.set_fields('enrollment', %L, '{"verdict": "strong"}')$$, :'enr2'), '22023', 'invalid_field_value', 'and the other campaign''s type applies to its enrollments');
select tests.as_admin();
select throws_ok($$update core.field_definitions set key = 'webshop' where key = 'has_webshop'$$, '22023', 'field_key_immutable', 'field keys cannot be renamed');

select tests.as_user(:'worker');
select throws_ok(format($$select api_v1.set_fields('company', %L, '{"brand_name": "x"}')$$, :'co'), '42501', 'forbidden', 'a worker cannot call client RPCs');

select * from finish();
rollback;
