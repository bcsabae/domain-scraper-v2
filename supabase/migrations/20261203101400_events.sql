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
    begin
      perform private.record_activity(
        v_task.workspace_id, 'task.due',
        jsonb_strip_nulls(jsonb_build_object(
          'company_id', v_task.company_id, 'contact_id', v_task.contact_id,
          'enrollment_id', v_task.enrollment_id, 'deal_id', v_task.deal_id
        )),
        jsonb_build_object('task_id', v_task.id, 'kind', v_task.kind, 'due_at', v_task.due_at, 'owner_id', v_task.owner_id)
      );
      v_count := v_count + 1;
    exception
      when others then
        raise warning 'task_due_failed task=% error=%', v_task.id, sqlerrm;
    end;
  end loop;
  return v_count;
end;
$$;

create index activities_task_due_idx on core.activities (workspace_id, (payload ->> 'task_id')) where type = 'task.due';


create function private.workspace_topic(p_workspace_id uuid)
returns text
language sql
immutable
set search_path = ''
as $$ select 'workspace:' || p_workspace_id $$;

create function private.broadcast_activity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object(
      'id', new.id, 'type', new.type, 'payload', new.payload, 'company_id', new.company_id, 'contact_id', new.contact_id,
      'enrollment_id', new.enrollment_id, 'deal_id', new.deal_id, 'actor_kind', new.actor_kind, 'created_at', new.created_at
    ),
    new.type,
    private.workspace_topic(new.workspace_id),
    true
  );
  return null;
end;
$$;

create trigger activities_broadcast
  after insert on core.activities
  for each row execute function private.broadcast_activity();

create function private.can_join_topic(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.readable_workspaces() w where private.workspace_topic(w) = p_topic)
$$;

grant execute on function private.can_join_topic(text) to authenticated;

create policy workspace_members_receive on realtime.messages
  for select to authenticated
  using (realtime.messages.extension = 'broadcast' and private.can_join_topic(realtime.topic()));
