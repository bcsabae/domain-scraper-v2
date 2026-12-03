begin;
\ir _helpers.psql
select plan(32);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('mia@example.test') as mia \gset
select tests.create_user('worker@example.test') as worker \gset
select tests.create_user('bob@example.test') as bob \gset
select tests.create_user('bobworker@example.test') as bob_worker \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset
select tests.create_workspace('Beta', :'bob') as ws_b \gset
select tests.add_member(:'ws', :'mia', 'member');
select tests.add_member(:'ws', :'worker', 'worker');
select tests.add_member(:'ws_b', :'bob_worker', 'worker');

create function pg_temp.as_service() returns void language sql as $$ select tests.act_as('service_role', '{"role": "service_role"}', '{}') $$;
grant execute on function pg_temp.as_service() to authenticated, service_role;

select tests.as_user(:'mia');
select throws_ok($$select api_v1.rotate_ingest_key()$$, '42501', 'forbidden', 'only an owner rotates the ingest key');
select tests.as_user(:'alice');
select api_v1.rotate_ingest_key() as ingest_key \gset
select api_v1.save_pipeline('{"name": "Out", "kind": "outreach", "stages": [{"key": "new"}]}') as p_out \gset
select api_v1.save_mail_account('gmail', 'me@agency.test') as account \gset
select api_v1.save_sender_identity(jsonb_build_object('mail_account_id', :'account', 'email', 'me@agency.test')) as sender \gset
select api_v1.create_campaign(jsonb_build_object('name', 'Inbound', 'pipeline_id', :'p_out', 'sender_identity_id', :'sender')) as camp \gset
select api_v1.create_campaign(jsonb_build_object('name', 'Secret', 'pipeline_id', :'p_out', 'sender_identity_id', :'sender')) as camp_other \gset
select tests.as_admin();
update core.workspaces set settings = settings || jsonb_build_object('ingest_campaign_id', :'camp') where id = :'ws';

select pg_temp.as_service();
select throws_ok($$select api_v1.ingest_lead('wrong', '{"contact": {"email": "a@b.test"}}')$$, '42501', 'invalid_ingest_key', 'a wrong ingest key is refused');
select throws_ok($$select api_v1.ingest_lead(null, '{"contact": {"email": "a@b.test"}}')$$, '42501', 'invalid_ingest_key', 'a missing ingest key is refused');
select throws_ok(format($$select api_v1.ingest_lead(%L, '{"company": {"name": "X"}}')$$, :'ingest_key'), '22023', 'contact_email_required', 'a form needs an email');
select is(api_v1.ingest_lead(:'ingest_key', jsonb_build_object(
  'campaign_id', :'camp_other',
  'company', jsonb_build_object('name', 'Lead Co', 'website', 'https://lead.test', 'tax_no', '999'),
  'contact', jsonb_build_object('email', 'boss@lead.test', 'full_name', 'Boss'),
  'message', 'Hello'
)), '{"ok": true}'::jsonb, 'the public answer reveals nothing');
select tests.as_admin();
select result from core.ingest_submissions where workspace_id = :'ws' order by created_at desc limit 1 \gset
select results_eq(
  format($$select c.name, c.source, c.tax_no, ct.email::text, ct.source, e.campaign_id from core.companies c
    join core.contacts ct on ct.id = %L join core.enrollments e on e.id = %L where c.id = %L$$,
    (:'result'::jsonb) ->> 'contact_id', (:'result'::jsonb) ->> 'enrollment_id', (:'result'::jsonb) ->> 'company_id'),
  format($$values ('Lead Co'::text, 'website form'::text, null::text, 'boss@lead.test'::text, 'website form'::text, %L::uuid)$$, :'camp'),
  'a form creates company, contact and enrollment; only whitelisted fields; only the configured campaign'
);
select is((select source from core.facts where company_id = ((:'result'::jsonb) ->> 'company_id')::uuid and field_key = 'name'), 'form', 'form values are low-priority form facts');
select is((select primary_contact_id from core.companies where id = ((:'result'::jsonb) ->> 'company_id')::uuid), ((:'result'::jsonb) ->> 'contact_id')::uuid, 'the form contact becomes primary');
select is((select actor_kind from core.activities where type = 'company.created' and company_id = ((:'result'::jsonb) ->> 'company_id')::uuid), 'system', 'ingest acts as the system');
select is((select count(*)::int from core.ingest_submissions where workspace_id = :'ws'), 1, 'each submission is logged');

select tests.as_user(:'alice');
select api_v1.upsert_company('{"name": "Real Name"}', '[{"kind": "domain", "url": "real.test"}]') as co_real \gset
select api_v1.pick_contact(:'co_real', 'owner@real.test', null, 'Owner') as ct_real \gset
select pg_temp.as_service();
select api_v1.ingest_lead(:'ingest_key', '{"company": {"name": "Spoofed", "website": "real.test"}, "contact": {"email": "owner@real.test", "full_name": "Spoof"}}');
select tests.as_admin();
select result as result2 from core.ingest_submissions where workspace_id = :'ws' order by created_at desc limit 1 \gset
select results_eq(
  format($$select (select name from core.companies where id = %L), (select full_name from core.contacts where id = %L)$$, :'co_real', :'ct_real'),
  $$values ('Real Name'::text, 'Owner'::text)$$,
  'a form never overwrites existing values'
);
select is(((:'result2'::jsonb) ->> 'company_id')::uuid, :'co_real'::uuid, 'a known website finds its company');

select tests.as_user(:'alice');
select api_v1.upsert_company('{"name": "Elsewhere"}') as co_else \gset
select api_v1.pick_contact(:'co_else', 'roamer@else.test', null, 'Roamer') as ct_roamer \gset
select pg_temp.as_service();
select api_v1.ingest_lead(:'ingest_key', '{"company": {"name": "New Place", "website": "newplace.test"}, "contact": {"email": "roamer@else.test"}, "message": "Hi again"}');
select tests.as_admin();
select result as result3 from core.ingest_submissions where workspace_id = :'ws' order by created_at desc limit 1 \gset
select results_eq(
  format($$select (select company_id from core.contacts where id = %L), (select contact_id from core.activities where type = 'note' and company_id = %L)$$,
    :'ct_roamer', (:'result3'::jsonb) ->> 'company_id'),
  format($$values (%L::uuid, null::uuid)$$, :'co_else'),
  'a contact of another company is not moved, and the note goes to the form''s company only'
);
update core.workspaces set settings = settings || '{"ingest_per_minute": 3}' where id = :'ws';
select pg_temp.as_service();
select throws_ok(format($$select api_v1.ingest_lead(%L, '{"company": {"website": "real.test"}, "contact": {"email": "owner@real.test"}}')$$, :'ingest_key'), '54000', 'rate_limited', 'repeat submissions for a known company count towards the limit');

select tests.as_user(:'mia');
select throws_ok(format($$select api_v1.start_mailbox_connect(%L)$$, :'account'), '42501', 'forbidden', 'only an owner connects a mailbox');
select tests.as_user(:'bob');
select throws_ok(format($$select api_v1.start_mailbox_connect(%L)$$, :'account'), 'P0002', 'mail_account_not_found', 'another workspace''s mailbox cannot be connected');
select tests.as_user(:'alice');
select api_v1.start_mailbox_connect(:'account') as state \gset
select pg_temp.as_service();
select throws_ok(format($$select api_v1.store_mailbox_token(%L, '{"access_token": "a"}')$$, :'state'), '22023', 'refresh_token_required', 'a token without refresh token is refused');
select throws_ok(format($$select api_v1.start_mailbox_connect(%L)$$, :'account'), '42501', null, 'the service role cannot start a connection');
select tests.as_admin();
select private.put_secret(private.oauth_state_secret('old-state'), jsonb_build_object('workspace_id', :'ws', 'mail_account_id', :'account', 'expires_at', now() - interval '1 minute')::text);
select pg_temp.as_service();
select throws_ok($$select api_v1.store_mailbox_token('old-state', '{"refresh_token": "r"}')$$, '42501', 'invalid_oauth_state', 'an expired state is refused');
select tests.as_admin();
select is(private.purge_expired_oauth_states(), 1, 'expired states are purged');
select tests.as_user(:'alice');
select api_v1.start_mailbox_connect(:'account') as state \gset
select pg_temp.as_service();
select is(api_v1.store_mailbox_token(:'state', '{"access_token": "a", "refresh_token": "r"}'), :'account'::uuid, 'a valid state stores the token');
select throws_ok(format($$select api_v1.store_mailbox_token(%L, '{"refresh_token": "r"}')$$, :'state'), '42501', 'invalid_oauth_state', 'a state works once');
select tests.as_admin();
select is((select secret_ref from core.mail_accounts where id = :'account'), :'ws' || ':mailbox:' || :'account', 'the mailbox points at its namespaced Vault secret');

select tests.as_user(:'worker');
select is(api_v1.read_secret(:'ws' || ':mailbox:' || :'account')::jsonb ->> 'refresh_token', 'r', 'the worker reads its workspace''s mailbox token');
select throws_ok($$select api_v1.read_secret('someone_else')$$, '42501', 'secret_not_available', 'but no unknown secret');
select tests.as_user(:'bob_worker');
select throws_ok(format($$select api_v1.read_secret(%L)$$, :'ws' || ':mailbox:' || :'account'), '42501', 'secret_not_available', 'nor another workspace''s');

select tests.as_user(:'mia');
select throws_ok(
  format($$select api_v1.save_webhook(jsonb_build_object('event', 'manual', 'url', 'https://evil.test', 'secret_ref', %L))$$, :'ws' || ':mailbox:' || :'account'),
  '22023', 'invalid_secret_ref', 'a webhook cannot point at the mailbox token'
);
select throws_ok($$select api_v1.save_scrape_profile('{"name": "p", "secret_refs": {"proxy": "elsewhere"}}')$$, '22023', 'invalid_secret_ref', 'nor can a profile');
select throws_ok($$select api_v1.store_secret('webhook', 'n8n', 's3cret')$$, '42501', 'forbidden', 'only an owner stores secrets');
select tests.as_user(:'alice');
select api_v1.store_secret('webhook', 'n8n', 's3cret') as hook_ref \gset
select is(:'hook_ref', :'ws' || ':webhook:n8n', 'stored secrets get a namespaced reference');
select lives_ok(format($$select api_v1.save_webhook(jsonb_build_object('event', 'manual', 'url', 'https://n8n.test', 'secret_ref', %L))$$, :'hook_ref'), 'which a webhook may use');
select tests.as_user(:'worker');
select is(api_v1.read_secret(:'hook_ref'), 's3cret', 'and the worker can read for delivery');

select * from finish();
rollback;
