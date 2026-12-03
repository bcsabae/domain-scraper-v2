begin;
\ir _helpers.psql
select plan(14);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('mia@example.test') as mia \gset
select tests.create_user('worker@example.test') as worker \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset
select tests.add_member(:'ws', :'mia', 'member');
select tests.add_member(:'ws', :'worker', 'worker');

select tests.as_user(:'mia');
select throws_ok($$select api_v1.rotate_ingest_key()$$, '42501', 'forbidden', 'only an owner rotates the ingest key');
select tests.as_user(:'alice');
select api_v1.rotate_ingest_key() as ingest_key \gset
select api_v1.save_pipeline('{"name": "Out", "kind": "outreach", "stages": [{"key": "new"}]}') as p_out \gset
select api_v1.save_mail_account('gmail', 'me@agency.test') as account \gset
select api_v1.save_sender_identity(jsonb_build_object('mail_account_id', :'account', 'email', 'me@agency.test')) as sender \gset
select api_v1.create_campaign(jsonb_build_object('name', 'Inbound', 'pipeline_id', :'p_out', 'sender_identity_id', :'sender')) as camp \gset

select tests.act_as('service_role', '{"role": "service_role"}', '{}');
select throws_ok($$select api_v1.ingest_lead('wrong', '{"contact": {"email": "a@b.test"}}')$$, '42501', 'invalid_ingest_key', 'a wrong ingest key is refused');
select api_v1.ingest_lead(:'ingest_key', jsonb_build_object(
  'campaign_id', :'camp',
  'company', jsonb_build_object('name', 'Lead Co', 'website', 'https://lead.test'),
  'contact', jsonb_build_object('email', 'boss@lead.test', 'full_name', 'Boss'),
  'message', 'Hello'
)) as result \gset
select tests.as_admin();
select results_eq(
  format($$select c.name, c.source, ct.email::text, ct.source, e.source from core.companies c join core.contacts ct on ct.id = %L join core.enrollments e on e.id = %L where c.id = %L$$,
    (:'result'::jsonb) ->> 'contact_id', (:'result'::jsonb) ->> 'enrollment_id', (:'result'::jsonb) ->> 'company_id'),
  $$values ('Lead Co'::text, 'website form'::text, 'boss@lead.test'::text, 'form'::text, 'website form'::text)$$,
  'ingest_lead creates company, contact and enrollment'
);
select is((select primary_contact_id from core.companies where id = ((:'result'::jsonb) ->> 'company_id')::uuid), ((:'result'::jsonb) ->> 'contact_id')::uuid, 'the form contact becomes primary');
select is((select actor_kind from core.activities where type = 'company.created' and company_id = ((:'result'::jsonb) ->> 'company_id')::uuid), 'system', 'ingest acts as the system');
update core.workspaces set settings = settings || '{"ingest_per_minute": 1}' where id = :'ws';
select tests.act_as('service_role', '{"role": "service_role"}', '{}');
select throws_ok(format($$select api_v1.ingest_lead(%L, '{"company": {"name": "Spam"}, "contact": {"email": "s@spam.test"}}')$$, :'ingest_key'), '54000', 'rate_limited', 'ingest is rate limited per workspace');

select tests.as_user(:'mia');
select throws_ok(format($$select api_v1.start_mailbox_connect(%L)$$, :'account'), '42501', 'forbidden', 'only an owner connects a mailbox');
select tests.as_user(:'alice');
select api_v1.start_mailbox_connect(:'account') as state \gset
select tests.act_as('service_role', '{"role": "service_role"}', '{}');
select throws_ok(format($$select api_v1.store_mailbox_token(%L, '{"access_token": "a"}')$$, :'state'), '22023', 'refresh_token_required', 'a token without refresh token is refused');
select throws_ok(format($$select api_v1.start_mailbox_connect(%L)$$, :'account'), '42501', null, 'the service role cannot start a connection');
select tests.as_user(:'alice');
select api_v1.start_mailbox_connect(:'account') as state \gset
select tests.act_as('service_role', '{"role": "service_role"}', '{}');
select is(api_v1.store_mailbox_token(:'state', '{"access_token": "a", "refresh_token": "r"}'), :'account'::uuid, 'a valid state stores the token');
select throws_ok(format($$select api_v1.store_mailbox_token(%L, '{"refresh_token": "r"}')$$, :'state'), '42501', 'invalid_oauth_state', 'a state works once');
select tests.as_admin();
select is((select secret_ref from core.mail_accounts where id = :'account'), 'mailbox_token:' || :'account', 'the mailbox points at its Vault secret');

select tests.as_user(:'worker');
select is(api_v1.read_secret('mailbox_token:' || :'account')::jsonb ->> 'refresh_token', 'r', 'the worker reads its workspace''s mailbox token');
select throws_ok($$select api_v1.read_secret('someone_else')$$, '42501', 'secret_not_available', 'but no other secret');

select * from finish();
rollback;
