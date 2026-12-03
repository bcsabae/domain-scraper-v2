create function private.fan_out_webhooks()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_webhook core.webhooks;
begin
  for v_webhook in
    select * from core.webhooks w
    where w.workspace_id = new.workspace_id and w.event = new.type
      and not (new.type = 'job.dead' and new.payload ->> 'kind' = 'webhook')
  loop
    if private.matches_condition(v_webhook.filter, new.payload) then
      perform private.enqueue_job(
        new.workspace_id, 'webhook', private.job_key('webhook', v_webhook.id::text, new.id::text),
        p_payload => jsonb_build_object(
          'webhook_id', v_webhook.id,
          'event', new.type,
          'activity_id', new.id,
          'occurred_at', new.created_at,
          'data', new.payload
        ),
        p_company_id => new.company_id
      );
    end if;
  end loop;
  return null;
end;
$$;

create trigger activities_fan_out_webhooks
  after insert on core.activities
  for each row execute function private.fan_out_webhooks();

create function private.emit_due_tasks()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_task core.tasks;
  v_count integer := 0;
begin
  for v_task in
    select t.* from core.tasks t
    where t.done_at is null and t.due_at <= now()
      and not exists (
        select 1 from core.activities a
        where a.workspace_id = t.workspace_id and a.type = 'task.due' and a.payload ->> 'task_id' = t.id::text
      )
    order by t.due_at
  loop
    perform private.record_activity(
      v_task.workspace_id, 'task.due',
      jsonb_strip_nulls(jsonb_build_object(
        'company_id', v_task.company_id, 'contact_id', v_task.contact_id,
        'enrollment_id', v_task.enrollment_id, 'deal_id', v_task.deal_id
      )),
      jsonb_build_object('task_id', v_task.id, 'kind', v_task.kind, 'due_at', v_task.due_at, 'owner_id', v_task.owner_id)
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

create index activities_task_due_idx on core.activities (workspace_id, (payload ->> 'task_id')) where type = 'task.due';

select cron.schedule('emit-due-tasks', '*/5 * * * *', 'select private.emit_due_tasks()');

alter publication supabase_realtime add table core.activities, core.jobs, core.messages, core.enrollments, core.crawl_runs;
