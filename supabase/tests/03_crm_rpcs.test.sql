begin;
\ir _helpers.psql
select plan(50);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('bob@example.test') as bob \gset
select tests.create_user('worker@example.test') as worker \gset
select tests.create_user('bot@example.test') as bot \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset
select tests.create_workspace('Beta', :'bob') as ws_b \gset
select tests.add_member(:'ws', :'worker', 'worker');
select tests.add_member(:'ws', :'bot', 'integration');
select tests.company(:'ws_b', 'Foreign') as co_foreign \gset

select tests.as_user(:'alice');

select api_v1.upsert_company('{"name": "Acme", "country": "HU", "tax_no": "111", "source": "maps search"}', '[{"kind": "domain", "url": "https://www.Acme.test/shop?x=1"}]') as co \gset
select results_eq(
  format($$select name, country::text, tax_no, source, domain from api_v1.companies where id = %L$$, :'co'),
  $$values ('Acme'::text, 'HU'::text, '111'::text, 'maps search'::text, 'acme.test'::text)$$,
  'upsert_company creates the company with fields, source and a normalised domain'
);
select is(api_v1.upsert_company('{"country": "HU", "tax_no": "111", "legal_name": "Acme Kft"}'), :'co'::uuid, 'the same tax number finds the company');
select is((select legal_name from core.companies where id = :'co'), 'Acme Kft', 'and adds the new values');
select is(api_v1.upsert_company('{"name": "Other"}', '[{"kind": "domain", "url": "acme.test"}]'), :'co'::uuid, 'the same website finds the company');
select is((select count(*)::int from core.activities where company_id = :'co' and type = 'company.created'), 1, 'company.created is recorded once');
select throws_ok($$select api_v1.upsert_company('{"country": "Hungary"}')$$, '22023', 'invalid_country', 'countries are ISO codes');
select throws_ok($$select api_v1.upsert_company('{}', '[{"kind": "domain", "url": "not a domain"}]')$$, '22023', 'invalid_domain', 'a website must be a domain');
select throws_ok($$select api_v1.upsert_company('{}', '[{"kind": "fax", "url": "x"}]')$$, '22023', 'invalid_presence_kind', 'presence kinds are fixed');

select api_v1.upsert_company('{"name": "Beta Shop"}') as co2 \gset
select api_v1.add_presence(:'co2', null, 'domain', 'javascript://evil.example/%0aalert(1)') as js_presence \gset
select is((select url from core.presences where id = :'js_presence'), 'https://evil.example', 'a website is stored as a clean https URL, whatever was sent');
select throws_ok(format($$select api_v1.add_presence(%L, null, 'domain', 'http://169.254.169.254/latest')$$, :'co2'), '22023', 'invalid_domain', 'IP addresses are not websites');
select throws_ok(format($$select api_v1.add_presence(%L, null, 'domain', 'http://intranet.internal')$$, :'co2'), '22023', 'invalid_domain', 'internal host names are not websites');
select throws_ok(format($$select api_v1.add_presence(%L, null, 'domain', 'http://localhost:8080')$$, :'co2'), '22023', 'invalid_domain', 'localhost is not a website');
select lives_ok(format($$select api_v1.add_presence(%L, null, 'maps', null, 'PlaceID-Abc')$$, :'co2'), 'a maps listing keeps its case-sensitive id');
select is((select identifier_norm from core.presences where company_id = :'co2' and kind = 'maps'), 'PlaceID-Abc', 'as given');
select throws_ok(format($$select api_v1.add_presence(%L, null, 'domain', 'https://acme.test')$$, :'co2'), '22023', 'presence_taken', 'a website of another company is refused');
select is((select count(*)::int from api_v1.company_detail where id = :'co' and jsonb_array_length(presences) = 1), 1, 'company_detail lists the company''s presences');
select throws_ok($$select api_v1.add_presence(null, null, 'domain', 'x.test')$$, '22023', 'subject_required', 'a presence needs an owner');

select api_v1.pick_contact(:'co', 'ann@acme.test', '+36301234567', 'Ann Smith', 'https://acme.test/kapcsolat') as ann \gset
select results_eq(
  format($$select full_name, email::text, phone_e164, kind, is_primary from api_v1.contacts where id = %L$$, :'ann'),
  $$values ('Ann Smith'::text, 'ann@acme.test'::text, '+36301234567'::text, 'person'::text, true)$$,
  'pick_contact creates a person contact and makes it primary'
);
select is((select source_url from core.facts where contact_id = :'ann' and field_key = 'email'), 'https://acme.test/kapcsolat', 'the page it came from is kept on its facts');
select is(api_v1.pick_contact(:'co', 'ANN@acme.test'), :'ann'::uuid, 'picking the same email again finds the contact');
select api_v1.pick_contact(:'co', 'info@acme.test') as info \gset
select is((select kind from core.contacts where id = :'info'), 'generic', 'a nameless pick is a generic contact');
select is((select primary_contact_id from core.companies where id = :'co'), :'info'::uuid, 'the latest pick becomes primary');
select throws_ok(format($$select api_v1.pick_contact(%L, 'ann@acme.test')$$, :'co2'), '22023', 'contact_belongs_to_other_company', 'a contact of another company is not stolen');
select throws_ok(format($$select api_v1.pick_contact(%L)$$, :'co'), '22023', 'contact_value_required', 'something must be picked');
select is((select count(*)::int from core.activities where type = 'contact.picked' and company_id = :'co'), 3, 'contact.picked is recorded per pick');

select api_v1.upsert_contact(jsonb_build_object('company_id', :'co2', 'email', 'bob@beta.test', 'full_name', 'Bob', 'role', 'CEO')) as bobc \gset
select is((select role from core.contacts where id = :'bobc'), 'CEO', 'upsert_contact sets plain columns');
select is(api_v1.upsert_contact('{"email": "bob@beta.test", "seniority": null}'::jsonb - 'seniority'), :'bobc'::uuid, 'upsert_contact dedups by email');
select throws_ok(format($$select api_v1.set_primary_contact(%L, %L)$$, :'co', :'bobc'), '22023', 'contact_not_in_company', 'a primary contact belongs to the company');
select lives_ok(format($$select api_v1.set_primary_contact(%L, %L)$$, :'co', :'ann'), 'set_primary_contact switches the primary');

select api_v1.add_note(jsonb_build_object('company_id', :'co'), 'Called, interested') as note \gset
select is((select payload ->> 'text' from api_v1.timeline where id = :'note'), 'Called, interested', 'add_note writes a note on the timeline');
select is((select actor_kind || ':' || actor_user_id from core.activities where id = :'note'), 'user:' || :'alice', 'with the acting user');
select throws_ok($$select api_v1.add_note('{}', 'x')$$, '22023', 'subject_required', 'a note needs a subject');
select throws_ok(format($$select api_v1.add_note(jsonb_build_object('company_id', %L), 'x')$$, :'co_foreign'), 'P0002', 'company_not_found', 'a note cannot target another workspace');

select api_v1.create_task(jsonb_build_object('contact_id', :'ann'), 'call', now() + interval '1 day') as task \gset
select results_eq(
  format($$select company_id, owner_id from core.tasks where id = %L$$, :'task'),
  format($$values (%L::uuid, %L::uuid)$$, :'co', :'alice'),
  'create_task fills the company and defaults the owner to the caller'
);
select lives_ok(format($$select api_v1.complete_task(%L)$$, :'task'), 'complete_task');
select is_empty('select 1 from api_v1.my_tasks', 'a done task leaves my_tasks');
select throws_ok(format($$select api_v1.create_task(jsonb_build_object('company_id', %L), 'lunch', now())$$, :'co'), '22023', 'invalid_task_kind', 'task kinds are fixed');

select throws_ok(format($$select api_v1.assign_owner('company', %L, %L)$$, :'co', :'bot'), '22023', 'owner_must_be_active_person', 'integration users cannot own');
select lives_ok(format($$select api_v1.assign_owner('company', %L, %L)$$, :'co', :'alice'), 'a member can own');
select throws_ok(format($$select api_v1.assign_owner('planet', %L, %L)$$, :'co', :'alice'), '22023', 'not_ownable', 'only some records have owners');

select lives_ok($$select api_v1.add_suppression('domain', 'https://www.Spam.test/x', 'asked')$$, 'add_suppression normalises a domain');
select tests.as_user(:'bot');
select throws_ok(format($$select api_v1.remove_suppression(%L)$$, (select id from core.suppressions limit 1)), '42501', 'forbidden', 'only an owner lifts a do-not-contact entry');
select tests.as_user(:'alice');
select is((select value from api_v1.suppressions where kind = 'domain'), 'spam.test', 'stored normalised');
select throws_ok($$select api_v1.add_suppression('email', 'nope', null)$$, '22023', 'invalid_suppression', 'a suppressed email must be an email');

select lives_ok(format($$select api_v1.archive('contact', %L)$$, :'ann'), 'archive a contact');
select is((select primary_contact_id from core.companies where id = :'co'), null, 'archiving the primary contact clears the pointer');
select lives_ok(format($$select api_v1.restore('contact', %L)$$, :'ann'), 'restore it');
select throws_ok(format($$select api_v1.archive('deal', %L)$$, :'co'), '22023', 'not_archivable', 'only companies, contacts and campaigns archive');

select tests.as_user(:'bot');
select lives_ok($$select api_v1.upsert_company('{"name": "From n8n"}')$$, 'an integration user may call client RPCs');
select tests.as_user(:'worker');
select throws_ok($$select api_v1.upsert_company('{"name": "x"}')$$, '42501', 'forbidden', 'the worker may not');

select * from finish();
rollback;
