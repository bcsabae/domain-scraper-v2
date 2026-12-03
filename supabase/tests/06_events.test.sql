begin;
\ir _helpers.psql
select plan(22);

select tests.create_user('alice@example.test') as alice \gset
select tests.create_workspace('Alpha', :'alice') as ws \gset
select tests.pipeline(:'ws', 'outreach') as p_out \gset
select tests.pipeline(:'ws', 'sales') as p_sales \gset
select tests.sender(:'ws') as sender \gset

create function pg_temp.keys(p_type text)
returns text[] language sql as $$
  select array(select jsonb_object_keys(payload) order by 1) from core.activities where type = p_type order by created_at desc limit 1
$$;
grant execute on function pg_temp.keys(text) to authenticated;

select tests.as_user(:'alice');
select api_v1.save_webhook('{"event": "enrollment.stage_changed", "url": "https://n8n.test/stage", "filter": {"field": "to_stage_key", "op": "eq", "value": "qualified"}}') as hook \gset
select api_v1.define_field('company', 'brand_name', 'Brand', 'text');
select api_v1.save_template('{"key": "t", "subject": "Hi", "body": "Hello {{full_name}}"}') as tpl \gset
select api_v1.create_campaign(jsonb_build_object('name', 'C', 'pipeline_id', :'p_out', 'sender_identity_id', :'sender')) as camp \gset
select api_v1.save_sequence_steps(:'camp', jsonb_build_array(jsonb_build_object('channel', 'email', 'template_id', :'tpl')));

select api_v1.upsert_company('{"name": "Acme"}', '[{"kind": "domain", "url": "acme.test"}]') as co \gset
select api_v1.upsert_company('{"name": "Acme 2"}') as co2 \gset
select api_v1.set_fields('company', :'co', '{"brand_name": "AcmeBrand"}');
select api_v1.set_fields('company', :'co', '{"brand_name": "AcmeBrand"}', 'crawl');
select api_v1.pick_contact(:'co', 'ann@acme.test', null, 'Ann') as ann \gset
select api_v1.enroll(:'camp', array[:'co']::uuid[]) as enr \gset
select api_v1.move_stage(:'enr', 'qualified');
select api_v1.move_stage(:'enr', 'qualified');
select api_v1.draft_message(:'enr') as msg \gset
select api_v1.mark_sent(:'msg');
select api_v1.create_deal(:'enr', null, '{}') as deal \gset
select api_v1.move_deal(:'deal', 'qualified');
select api_v1.close_deal(:'deal', false, 'budget');
select api_v1.merge_companies(:'co2', :'co');
select api_v1.create_task(jsonb_build_object('company_id', :'co'), 'call', now() - interval '1 minute');

select results_eq(
  $$select type, count(*)::int from core.activities where type <> 'note' group by type order by type$$,
  $$values
    ('company.created'::text, 2), ('company.merged', 1), ('contact.picked', 1), ('deal.closed', 1), ('deal.created', 1),
    ('deal.stage_changed', 1), ('enrollment.created', 1), ('enrollment.stage_changed', 1), ('fields.changed', 4),
    ('message.drafted', 1), ('message.sent', 1)$$,
  'each action emits its event exactly once; repeats that change nothing emit nothing'
);
select is(pg_temp.keys('company.created'), array['company_id', 'source'], 'company.created payload');
select is(pg_temp.keys('company.merged'), array['company_id', 'merged_company_id'], 'company.merged payload');
select is(pg_temp.keys('contact.picked'), array['company_id', 'contact_id', 'source_url'], 'contact.picked payload');
select is(pg_temp.keys('fields.changed'), array['changes', 'entity', 'id', 'source'], 'fields.changed payload');
select is(
  (select payload -> 'changes' -> 'brand_name' from core.activities where type = 'fields.changed' and payload ->> 'entity' = 'company' and payload -> 'changes' ? 'brand_name'),
  '{"from": null, "to": "AcmeBrand"}'::jsonb,
  'fields.changed carries from and to per key'
);
select is(pg_temp.keys('enrollment.created'), array['campaign_id', 'company_id', 'contact_id', 'enrollment_id', 'outcome_reason', 'source', 'stage_key'], 'enrollment.created payload');
select is(pg_temp.keys('enrollment.stage_changed'), array['campaign_id', 'enrollment_id', 'from_stage_key', 'reason', 'to_stage_key'], 'enrollment.stage_changed payload');
select is(pg_temp.keys('message.drafted'), array['enrollment_id', 'message_id', 'step_id', 'template_id'], 'message.drafted payload');
select is(pg_temp.keys('message.sent'), array['delivery', 'enrollment_id', 'message_id', 'sent_at'], 'message.sent payload');
select is(pg_temp.keys('deal.created'), array['company_id', 'currency', 'deal_id', 'enrollment_id', 'stage_key', 'value'], 'deal.created payload');
select is(pg_temp.keys('deal.stage_changed'), array['deal_id', 'from_stage_key', 'to_stage_key'], 'deal.stage_changed payload');
select is(pg_temp.keys('deal.closed'), array['deal_id', 'reason', 'stage_key', 'won'], 'deal.closed payload');

select tests.as_admin();
select is(private.emit_due_tasks(), 1, 'a due task emits task.due');
select is(private.emit_due_tasks(), 0, 'only once');
select is(pg_temp.keys('task.due'), array['due_at', 'kind', 'owner_id', 'task_id'], 'task.due payload');

select results_eq(
  format($$select payload ->> 'event', payload -> 'data' ->> 'to_stage_key', payload ? 'activity_id' from core.jobs where kind = 'webhook' and payload ->> 'webhook_id' = %L$$, :'hook'),
  $$values ('enrollment.stage_changed'::text, 'qualified'::text, true)$$,
  'a matching event queues one webhook delivery with the event payload'
);
select tests.as_user(:'alice');
select api_v1.move_stage(:'enr', 'disqualified');
select is((select count(*)::int from core.jobs where kind = 'webhook' and payload ->> 'webhook_id' = :'hook'), 1, 'an event outside the webhook filter queues nothing');
select tests.as_admin();

select is_empty(
  $$select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'core'$$,
  'no core table is published; clients get events, not table rows'
);
select is((select count(*)::int from cron.job where jobname = 'emit-due-tasks'), 1, 'due tasks are checked on a schedule');
select is(
  (select count(*)::int from realtime.messages where topic = 'workspace:' || :'ws' and event = 'deal.closed'),
  1, 'each event is broadcast on the workspace topic'
);
select ok(
  (select bool_and(type = any (private.event_names()) or type = 'note') from core.activities),
  'every recorded type is a contract event or a note'
);

select * from finish();
rollback;
