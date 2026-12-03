begin;
\ir _helpers.psql
select plan(52);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_user('worker@example.test') as worker \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset
select tests.add_member(:'ws', :'worker', 'worker');
select tests.pipeline(:'ws', 'outreach') as p_out \gset
select tests.sender(:'ws', 'me@agency.test') as sender \gset
update core.sender_identities set display_name = 'Csaba' where id = :'sender';

select tests.as_user(:'alice');
select api_v1.save_pipeline('{"name": "Sales", "kind": "sales", "stages": [{"key": "proposal", "label": "Proposal"}, {"key": "negotiation", "label": "Negotiation"}, {"key": "won", "label": "Won", "kind": "won"}, {"key": "lost", "label": "Lost", "kind": "lost"}]}') as p_sales \gset

select throws_ok($$select api_v1.create_campaign('{"name": "x"}')$$, '22023', 'pipeline_required', 'a campaign needs a pipeline');
select throws_ok(format($$select api_v1.create_campaign(jsonb_build_object('name', 'x', 'pipeline_id', %L, 'sender_identity_id', %L))$$, :'p_sales', :'sender'), '22023', 'pipeline_kind_mismatch', 'a campaign needs an outreach pipeline');
select api_v1.create_campaign(jsonb_build_object(
  'name', 'Builders', 'pipeline_id', :'p_out', 'sender_identity_id', :'sender',
  'settings', jsonb_build_object('stage_on_sent', 'qualified', 'stage_on_deal', 'won')
)) as camp \gset
select is((select default_send_mode from api_v1.campaigns where id = :'camp'), 'draft_only', 'the default send mode is draft only');

select api_v1.define_field('company', 'has_webshop', 'Has webshop', 'boolean');
select api_v1.define_field('company', 'brand_name', 'Brand', 'text');
select api_v1.save_qualification_rules(:'camp', '[{"condition": {"field": "has_webshop", "op": "eq", "value": false}, "stage_key": "disqualified", "outcome_reason": "no webshop"}]');
select throws_ok(format($$select api_v1.save_qualification_rules(%L, '[{"condition": {"field": "x", "op": "like"}, "stage_key": "new"}]')$$, :'camp'), '22023', 'invalid_condition', 'rule conditions are validated');

select api_v1.upsert_company('{"name": "Shop", "brand_name": "ShopBrand", "has_webshop": true}') as co_shop \gset
select api_v1.upsert_company('{"name": "Plain", "has_webshop": false}') as co_plain \gset
select api_v1.pick_contact(:'co_shop', 'owner@shop.test', null, 'Olga') as olga \gset

select is((select count(*)::int from api_v1.enroll(:'camp', array[:'co_shop', :'co_plain']::uuid[])), 2, 'enroll returns the new enrollments');
select is((select count(*)::int from api_v1.enroll(:'camp', array[:'co_shop']::uuid[])), 0, 'enrolling again adds nothing');
select id as enr_shop from core.enrollments where company_id = :'co_shop' \gset
select id as enr_plain from core.enrollments where company_id = :'co_plain' \gset
select results_eq(
  format($$select stage_key, outcome_reason from api_v1.campaign_board where id = %L$$, :'enr_plain'),
  $$values ('disqualified'::text, 'no webshop'::text)$$,
  'a matching qualification rule sorts the lead'
);
select is((select stage_key from api_v1.campaign_board where id = :'enr_shop'), 'new', 'a lead no rule matches starts at the first stage');
select is((select payload ->> 'stage_key' from core.activities where enrollment_id = :'enr_plain' and type = 'enrollment.created'), 'disqualified', 'enrollment.created carries the final stage');

select lives_ok(format($$select api_v1.move_stage(%L, 'qualified', 'looks good')$$, :'enr_plain'), 'move_stage');
select results_eq(
  format($$select payload ->> 'from_stage_key', payload ->> 'to_stage_key' from core.activities where enrollment_id = %L and type = 'enrollment.stage_changed'$$, :'enr_plain'),
  $$values ('disqualified', 'qualified')$$,
  'a stage change is logged with from and to'
);
select throws_ok(format($$select api_v1.move_stage(%L, 'nowhere')$$, :'enr_plain'), 'P0002', 'stage_not_found', 'unknown stages are refused');

select throws_ok(format($$select api_v1.draft_message(%L)$$, :'enr_shop'), '22023', 'no_email_step', 'drafting needs an email step');
select api_v1.save_template('{"key": "first-touch", "subject": "Hello {{brand_name}}", "body": "Hi {{full_name}}, {{brand_name}} looks great. {{sender_name}}"}') as tpl1 \gset
select api_v1.save_template('{"key": "first-touch", "subject": "Hi {{brand_name}}", "body": "Hello {{full_name}} from {{sender_name}} about {{brand_name}}"}') as tpl2 \gset
select is((select array_agg(version || ':' || active order by version) from api_v1.templates where key = 'first-touch'), array['1:false', '2:true'], 'a new template version becomes the active one');
select api_v1.save_template('{"key": "follow-up", "subject": "Re: {{brand_name}}", "body": "Any thoughts, {{full_name}}?"}') as tpl_follow \gset
select api_v1.save_sequence_steps(:'camp', jsonb_build_array(
  jsonb_build_object('channel', 'email', 'template_id', :'tpl1'),
  jsonb_build_object('channel', 'email', 'delay_days', 7, 'template_id', :'tpl_follow')
));
select id as step1 from core.sequence_steps where campaign_id = :'camp' and position = 0 \gset

select api_v1.draft_message(:'enr_shop') as msg \gset
select results_eq(
  format($$select subject, body, to_email::text, template_id, status from api_v1.inbox where id = %L$$, :'msg'),
  format($$values ('Hi ShopBrand'::text, 'Hello Olga from Csaba about ShopBrand'::text, 'owner@shop.test'::text, %L::uuid, 'draft'::text)$$, :'tpl2'),
  'draft_message fills the active version for the primary contact'
);
select is(api_v1.draft_message(:'enr_shop'), :'msg'::uuid, 'drafting the same step twice returns the existing draft');
select is((select count(*)::int from core.activities where type = 'message.drafted' and enrollment_id = :'enr_shop'), 1, 'message.drafted is recorded once');

select api_v1.pick_contact(:'co_plain', 'x@plain.test', null, 'Pat') as pat \gset
select throws_ok(format($$select api_v1.draft_message(%L)$$, :'enr_plain'), '22023', 'empty_placeholder', 'an empty placeholder blocks the draft');
select api_v1.set_fields('company', :'co_plain', '{"brand_name": "PlainBrand"}');
select api_v1.add_suppression('domain', 'plain.test', 'asked');
select throws_ok(format($$select api_v1.draft_message(%L)$$, :'enr_plain'), '22023', 'recipient_suppressed', 'a suppressed recipient blocks the draft');

select lives_ok(format($$select api_v1.approve_message(%L)$$, :'msg'), 'approve a draft');
select results_eq(
  format($$select status, delivery from core.messages where id = %L$$, :'msg'),
  $$values ('approved'::text, 'gmail_draft'::text)$$,
  'draft_only campaigns turn an approval into a Gmail draft'
);
select is((select payload ->> 'action' from core.jobs where kind = 'send' and payload ->> 'message_id' = :'msg' and status = 'queued'), 'create_draft', 'and queue the Gmail call for the worker');
select throws_ok(format($$select api_v1.approve_message(%L)$$, :'msg'), '22023', 'message_status_conflict', 'an approved message cannot be approved again');

select lives_ok(format($$select api_v1.schedule_message(%L, now() + interval '2 days')$$, :'msg'), 'schedule a message');
select results_eq(
  format($$select status, delivery, (select count(*)::int from core.jobs where kind = 'send' and status = 'queued' and payload ->> 'message_id' = %L) from core.messages where id = %L$$, :'msg', :'msg'),
  $$values ('scheduled'::text, 'app_send'::text, 1)$$,
  'scheduling replaces the queued Gmail draft call with one send'
);
select is((select run_after::date from core.jobs where kind = 'send' and status = 'queued' and payload ->> 'message_id' = :'msg'), (now() + interval '2 days')::date, 'the send runs at the scheduled time');
select throws_ok(format($$select api_v1.schedule_message(%L, now() - interval '1 hour')$$, :'msg'), '22023', 'send_at_in_past', 'no scheduling in the past');
select lives_ok(format($$select api_v1.unschedule_message(%L)$$, :'msg'), 'unschedule');
select results_eq(
  format($$select status, (select count(*)::int from core.jobs where kind = 'send' and status = 'queued' and payload ->> 'message_id' = %L) from core.messages where id = %L$$, :'msg', :'msg'),
  $$values ('approved'::text, 0)$$,
  'unscheduling cancels the send'
);
select lives_ok(format($$select api_v1.send_now(%L)$$, :'msg'), 'send now');
select is((select status from core.messages where id = :'msg'), 'scheduled', 'send now queues an immediate send');

select lives_ok(format($$select api_v1.mark_sent(%L, now())$$, :'msg'), 'mark a message sent by hand');
select results_eq(
  format($$select current_step_id, next_action_at::date, stage_key from api_v1.campaign_board where id = %L$$, :'enr_shop'),
  format($$values (%L::uuid, (now() + interval '7 days')::date, 'qualified'::text)$$, :'step1'),
  'sending advances the step, schedules the follow-up and applies stage_on_sent'
);
select is((select count(*)::int from core.jobs where kind = 'send' and status = 'queued' and payload ->> 'message_id' = :'msg'), 0, 'marking sent cancels any queued send');
select is((select count(*)::int from core.activities where type = 'message.sent' and enrollment_id = :'enr_shop'), 1, 'message.sent is recorded');
select api_v1.draft_message(:'enr_shop') as msg2 \gset
select is((select step_id from core.messages where id = :'msg2'), (select id from core.sequence_steps where campaign_id = :'camp' and position = 1), 'the next draft uses the follow-up step');

select api_v1.update_campaign(:'camp', '{"default_send_mode": "scheduled"}');
select api_v1.approve_message(:'msg2');
select is((select status || ':' || delivery from core.messages where id = :'msg2'), 'scheduled:app_send', 'scheduled campaigns turn an approval into a scheduled send');

select api_v1.create_deal(:'enr_shop', null, '{"value": 1200, "currency": "EUR", "fields": {}}') as deal \gset
select results_eq(
  format($$select name, stage_key, value, currency, company_id from api_v1.deal_board where id = %L$$, :'deal'),
  format($$values ('Shop'::text, 'proposal'::text, 1200::numeric, 'EUR'::text, %L::uuid)$$, :'co_shop'),
  'create_deal hands the lead to the only sales pipeline'
);
select is((select stage_key from api_v1.campaign_board where id = :'enr_shop'), 'won', 'and applies stage_on_deal to the enrollment');
select lives_ok(format($$select api_v1.move_deal(%L, 'negotiation')$$, :'deal'), 'move_deal');
select throws_ok(format($$select api_v1.move_deal(%L, 'won')$$, :'deal'), '22023', 'use_close_deal', 'closing goes through close_deal');
select lives_ok(format($$select api_v1.close_deal(%L, true, 'signed')$$, :'deal'), 'close_deal');
select results_eq(
  format($$select stage_kind, closed_at is not null, outcome_reason from api_v1.deal_board where id = %L$$, :'deal'),
  $$values ('won'::text, true, 'signed'::text)$$,
  'a won deal sits in the won stage with a close date'
);
select is(
  (select array_agg(type order by created_at) from core.activities where deal_id = :'deal'),
  array['deal.created', 'deal.stage_changed', 'deal.closed'],
  'deal events are recorded'
);

select api_v1.upsert_company('{"name": "Shop duplicate"}') as co_dup \gset
select api_v1.pick_contact(:'co_dup', 'sales@shop.test', null, 'Sam') as sam \gset
select api_v1.enroll(:'camp', array[:'co_dup']::uuid[]);
select id as enr_dup from core.enrollments where company_id = :'co_dup' \gset
select api_v1.add_note(jsonb_build_object('enrollment_id', :'enr_dup'), 'dup note');
select lives_ok(format($$select api_v1.merge_companies(%L, %L)$$, :'co_dup', :'co_shop'), 'merge_companies');
select results_eq(
  format($$select (select company_id from core.contacts where id = %L), (select count(*)::int from core.enrollments where company_id = %L and campaign_id = %L)$$, :'sam', :'co_shop', :'camp'),
  format($$values (%L::uuid, 1)$$, :'co_shop'),
  'contacts move to the winner and a shared campaign keeps one enrollment'
);
select is((select enrollment_id from core.activities where payload ->> 'text' = 'dup note'), :'enr_shop'::uuid, 'the folded enrollment''s timeline moves to the kept one');
select is_empty(format($$select 1 from api_v1.companies where id = %L$$, :'co_dup'), 'the merged company leaves the lists');
select throws_ok(format($$select api_v1.merge_companies(%L, %L)$$, :'co_shop', :'co_shop'), '22023', 'merge_into_self', 'a company cannot merge into itself');
select lives_ok(format($$select api_v1.merge_contacts(%L, %L)$$, :'sam', :'olga'), 'merge_contacts');
select is((select merged_into_id from core.contacts where id = :'sam'), :'olga'::uuid, 'the loser points at the winner');

select tests.as_user(:'worker');
select throws_ok(format($$select api_v1.move_stage(%L, 'new')$$, :'enr_shop'), '42501', 'forbidden', 'the worker cannot move stages');

select * from finish();
rollback;
