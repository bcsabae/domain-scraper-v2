begin;
\ir _helpers.psql
select plan(31);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset

select tests.as_user(:'alice');
select api_v1.save_mail_account('gmail', 'me@agency.test') as account \gset
select is(api_v1.save_mail_account('gmail', 'ME@agency.test'), :'account'::uuid, 'save_mail_account is idempotent per login');
select api_v1.save_sender_identity(jsonb_build_object('mail_account_id', :'account', 'email', 'me@agency.test', 'display_name', 'Me')) as sender \gset
select api_v1.save_sender_identity(jsonb_build_object('id', :'sender', 'signature_html', '<p>Me</p>'));
select results_eq(
  format($$select display_name, signature_html, connected from api_v1.sender_identities where id = %L$$, :'sender'),
  $$values ('Me'::text, '<p>Me</p>'::text, false)$$,
  'save_sender_identity creates and updates; a mailbox without a token is not connected'
);
select api_v1.save_pipeline('{"name": "Out", "kind": "outreach", "stages": [{"key": "new"}, {"key": "contacted"}, {"key": "replied"}, {"key": "lost", "kind": "lost"}]}') as p_out \gset

select throws_ok(
  format($$select api_v1.create_campaign(jsonb_build_object('name', 'x', 'pipeline_id', %L, 'sender_identity_id', %L, 'settings', '{"stage_on_sent": "nowhere"}'::jsonb))$$, :'p_out', :'sender'),
  '22023', 'unknown_campaign_stage', 'campaign stage settings must name stages of its pipeline'
);
select throws_ok(
  format($$select api_v1.create_campaign(jsonb_build_object('name', 'x', 'pipeline_id', %L, 'sender_identity_id', %L, 'settings', '{"send_delay_minutes": "soon"}'::jsonb))$$, :'p_out', :'sender'),
  '22023', 'invalid_campaign_settings', 'campaign settings follow their schema'
);
select throws_ok(
  format($$select api_v1.create_campaign(jsonb_build_object('name', 'x', 'pipeline_id', %L, 'sender_identity_id', %L, 'default_send_mode', 'yolo'))$$, :'p_out', :'sender'),
  '22023', 'invalid_send_mode', 'send modes are fixed'
);
select api_v1.create_campaign(jsonb_build_object('name', 'C', 'pipeline_id', :'p_out', 'sender_identity_id', :'sender', 'settings', '{"stage_on_sent": "contacted"}'::jsonb)) as camp \gset

select throws_ok($$select api_v1.save_template('{"key": "bad", "subject": "Hi {{Brand-Name}}", "body": "x"}')$$, '22023', 'invalid_placeholder', 'malformed placeholders are refused');
select api_v1.save_template('{"key": "first", "subject": "Hi", "body": "Hello {{full_name}}"}') as tpl1 \gset
select api_v1.save_template('{"key": "first", "subject": "Hi", "body": "Hey {{full_name}}", "activate": false}') as tpl1b \gset
select is((select active from api_v1.templates where id = :'tpl1b'), false, 'a version can be saved without activating it');
select lives_ok(format($$select api_v1.activate_template(%L)$$, :'tpl1b'), 'activate_template');
select is((select array_agg(version || ':' || active order by version) from api_v1.templates where key = 'first'), array['1:false', '2:true'], 'one active version per key');
select api_v1.save_template('{"key": "second", "subject": "Again", "body": "Ping {{full_name}}"}') as tpl2 \gset
select throws_ok(
  format($$select api_v1.save_sequence_steps(%L, '[{"channel": "email"}]')$$, :'camp'),
  '22023', 'template_required', 'an email step needs a template'
);
select api_v1.save_sequence_steps(:'camp', jsonb_build_array(
  jsonb_build_object('channel', 'email', 'template_id', :'tpl1'),
  jsonb_build_object('channel', 'call', 'delay_days', 3),
  jsonb_build_object('channel', 'email', 'delay_days', 7, 'template_id', :'tpl2')
));

select api_v1.upsert_company('{"name": "Acme", "country": "HU", "tax_no": "777"}', '[{"kind": "domain", "url": "acme.test"}]') as co \gset
select is(api_v1.upsert_company('{"tax_no": "777"}'), :'co'::uuid, 'a tax number without a country still finds the company');
select api_v1.pick_contact(:'co', 'ann@acme.test', null, 'Ann') as ann \gset
select api_v1.enroll(:'camp', array[:'co']::uuid[]) as enr \gset
select api_v1.draft_message(:'enr') as msg \gset
select api_v1.create_gmail_draft(:'msg');
select results_eq(
  format($$select status, delivery, (select payload ->> 'action' from core.jobs where kind = 'send' and payload ->> 'message_id' = %L) from core.messages where id = %L$$, :'msg', :'msg'),
  $$values ('approved'::text, 'gmail_draft'::text, 'create_draft'::text)$$,
  'create_gmail_draft approves the message and queues the Gmail call'
);
select is((select jsonb_array_length(messages) from api_v1.enrollment_detail where id = :'enr'), 1, 'enrollment_detail lists its messages');
select tests.as_admin();
select throws_ok(
  format($$insert into core.messages (workspace_id, enrollment_id, step_id, direction, status) select workspace_id, enrollment_id, step_id, 'out', 'draft' from core.messages where id = %L$$, :'msg'),
  '23505', null, 'the database allows one live message per enrollment step'
);
select tests.as_user(:'alice');

select throws_ok(format($$select api_v1.mark_sent(%L)$$, gen_random_uuid()), 'P0002', 'message_not_found', 'an unknown message is not found');
select api_v1.move_stage(:'enr', 'replied');
select api_v1.mark_sent(:'msg', now());
select is((select stage_key from api_v1.campaign_board where id = :'enr'), 'replied', 'stage_on_sent never moves a lead backwards');
select is((select next_action_at::date from core.enrollments where id = :'enr'), (now() + interval '3 days')::date, 'the follow-up is the next step of any channel');
select throws_ok(format($$select api_v1.mark_sent(%L)$$, :'msg'), '22023', 'message_status_conflict', 'a sent message cannot be sent again');

select tests.as_admin();
update core.enrollments set next_action_at = now() - interval '1 minute' where id = :'enr';
select is(private.schedule_due_steps(), 1, 'a due follow-up is acted on');
select is((select kind from core.tasks where enrollment_id = :'enr'), 'call', 'a call step becomes a call task');
select tests.as_user(:'alice');

select api_v1.upsert_company('{"name": "Sub"}', '[{"kind": "domain", "url": "shop.blocked.test"}]') as co_sub \gset
select api_v1.pick_contact(:'co_sub', 'boss@gmail.test', null, 'Boss') as boss \gset
select api_v1.enroll(:'camp', array[:'co_sub']::uuid[]) as enr_sub \gset
select api_v1.add_suppression('domain', 'blocked.test', 'asked') as supp \gset
select throws_ok(format($$select api_v1.draft_message(%L)$$, :'enr_sub'), '22023', 'recipient_suppressed', 'a suppressed company domain blocks a free-mail recipient too');
select lives_ok(format($$select api_v1.remove_suppression(%L)$$, :'supp'), 'remove_suppression');
select lives_ok(format($$select api_v1.draft_message(%L)$$, :'enr_sub'), 'then the draft goes through');

select api_v1.upsert_company('{"name": "Nobody"}') as co_nobody \gset
select api_v1.enroll(:'camp', array[:'co_nobody']::uuid[]) as enr_nobody \gset
select throws_ok(format($$select api_v1.draft_message(%L)$$, :'enr_nobody'), '22023', 'no_recipient', 'a lead without a contact email cannot be drafted');

select api_v1.update_campaign(:'camp', '{"status": "finished"}');
select throws_ok(format($$select api_v1.enroll(%L, array[%L]::uuid[])$$, :'camp', :'co_nobody'), '22023', 'campaign_closed', 'a finished campaign takes no leads');

select api_v1.save_pipeline('{"name": "S1", "kind": "sales", "stages": [{"key": "open"}]}');
select api_v1.save_pipeline('{"name": "S2", "kind": "sales", "stages": [{"key": "open"}]}') as p_s2 \gset
select throws_ok(format($$select api_v1.create_deal(null, %L, '{}')$$, :'co'), '22023', 'pipeline_required', 'with two sales pipelines the deal must name one');
select api_v1.create_deal(null, :'co', jsonb_build_object('pipeline_id', :'p_s2')) as deal \gset
select throws_ok(format($$select api_v1.close_deal(%L, true)$$, :'deal'), '22023', 'no_closing_stage', 'closing needs a won stage');

select api_v1.upsert_company('{"name": "Winner"}') as winner \gset
select api_v1.upsert_company('{"name": "Loser", "legal_name": "Loser Ltd"}') as loser \gset
select api_v1.merge_companies(:'loser', :'winner');
select results_eq(
  format($$select name, legal_name from core.companies where id = %L$$, :'winner'),
  $$values ('Winner'::text, 'Loser Ltd'::text)$$,
  'a merge keeps the winner''s values and only fills its gaps'
);
select throws_ok(format($$select api_v1.merge_contacts(%L, %L)$$, :'ann', :'boss'), '22023', 'contacts_in_different_companies', 'contacts merge only within one company');

select api_v1.save_webhook('{"event": "manual", "url": "https://n8n.test"}') as hook \gset
select lives_ok(format($$select api_v1.delete_webhook(%L)$$, :'hook'), 'delete_webhook');
select api_v1.save_segment('{"name": "S", "kind": "static"}') as seg \gset
select api_v1.add_to_segment(:'seg', array[:'co']::uuid[]);
select api_v1.remove_from_segment(:'seg', array[:'co']::uuid[]);
select is((select member_count from api_v1.segments where id = :'seg'), 0::bigint, 'remove_from_segment');

select * from finish();
rollback;
