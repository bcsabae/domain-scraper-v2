create function private.campaign_settings_schema()
returns json
language sql
immutable
set search_path = ''
as $$
  select '{
    "type": "object",
    "additionalProperties": false,
    "properties": {
      "stage_on_sent": {"type": "string"},
      "stage_on_reply": {"type": "string"},
      "stage_on_deal": {"type": "string"},
      "send_delay_minutes": {"type": "integer", "minimum": 0}
    }
  }'::json
$$;

create function private.require_campaign_refs(p_workspace_id uuid, p_values jsonb)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_values ? 'pipeline_id' then
    perform private.require_row(p_workspace_id, 'pipelines', (p_values ->> 'pipeline_id')::uuid, 'pipeline_not_found');
  end if;
  if p_values ? 'sender_identity_id' then
    perform private.require_row(p_workspace_id, 'sender_identities', (p_values ->> 'sender_identity_id')::uuid, 'sender_identity_not_found');
  end if;
  if p_values ->> 'scrape_profile_id' is not null then
    perform private.require_row(p_workspace_id, 'scrape_profiles', (p_values ->> 'scrape_profile_id')::uuid, 'scrape_profile_not_found');
  end if;
  if p_values ? 'settings' and not extensions.jsonb_matches_schema(private.campaign_settings_schema(), p_values -> 'settings') then
    perform private.invalid('invalid_campaign_settings');
  end if;
  if p_values ? 'default_send_mode' and not coalesce(p_values ->> 'default_send_mode' = any (private.send_modes()), false) then
    perform private.invalid('invalid_send_mode', p_values ->> 'default_send_mode');
  end if;
  if p_values ? 'status' and not coalesce(p_values ->> 'status' = any (private.campaign_statuses()), false) then
    perform private.invalid('invalid_campaign_status', p_values ->> 'status');
  end if;
end;
$$;

create function private.require_campaign_stages(p_workspace_id uuid, p_campaign_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_key text;
begin
  for v_key in
    select c.settings ->> k from core.campaigns c, unnest(array['stage_on_sent', 'stage_on_reply', 'stage_on_deal']) k
    where c.workspace_id = p_workspace_id and c.id = p_campaign_id and c.settings ? k
      and not exists (select 1 from core.stages s where s.workspace_id = c.workspace_id and s.pipeline_id = c.pipeline_id and s.key = c.settings ->> k)
  loop
    perform private.invalid('unknown_campaign_stage', v_key);
  end loop;
end;
$$;

create function api_v1.create_campaign(p_values jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_values jsonb := coalesce(p_values, '{}');
  v_id uuid;
begin
  if coalesce(btrim(v_values ->> 'name'), '') = '' then
    perform private.invalid('campaign_name_required');
  end if;
  if v_values ->> 'pipeline_id' is null then
    perform private.invalid('pipeline_required');
  end if;
  if v_values ->> 'sender_identity_id' is null then
    perform private.invalid('sender_identity_required');
  end if;
  perform private.require_campaign_refs(v_workspace_id, v_values);
  insert into core.campaigns (workspace_id, name, pipeline_id, sender_identity_id, scrape_profile_id, default_send_mode, status, view, settings)
  values (
    v_workspace_id,
    v_values ->> 'name',
    (v_values ->> 'pipeline_id')::uuid,
    (v_values ->> 'sender_identity_id')::uuid,
    (v_values ->> 'scrape_profile_id')::uuid,
    coalesce(v_values ->> 'default_send_mode', 'draft_only'),
    coalesce(v_values ->> 'status', 'active'),
    coalesce(v_values -> 'view', '{}'),
    coalesce(v_values -> 'settings', '{}')
  )
  returning id into v_id;
  perform private.require_campaign_stages(v_workspace_id, v_id);
  return v_id;
end;
$$;

create function api_v1.update_campaign(p_id uuid, p_values jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_values jsonb := coalesce(p_values, '{}');
begin
  perform private.require_row(v_workspace_id, 'campaigns', p_id, 'campaign_not_found');
  perform private.require_campaign_refs(v_workspace_id, v_values);
  update core.campaigns
  set name = coalesce(v_values ->> 'name', name),
      pipeline_id = coalesce((v_values ->> 'pipeline_id')::uuid, pipeline_id),
      sender_identity_id = coalesce((v_values ->> 'sender_identity_id')::uuid, sender_identity_id),
      scrape_profile_id = case when v_values ? 'scrape_profile_id' then (v_values ->> 'scrape_profile_id')::uuid else scrape_profile_id end,
      default_send_mode = coalesce(v_values ->> 'default_send_mode', default_send_mode),
      status = coalesce(v_values ->> 'status', status),
      view = coalesce(v_values -> 'view', view),
      settings = coalesce(v_values -> 'settings', settings)
  where workspace_id = v_workspace_id and id = p_id;
  perform private.require_campaign_stages(v_workspace_id, p_id);
end;
$$;

create function private.recipient(p_workspace_id uuid, p_enrollment core.enrollments)
returns core.contacts
language sql
stable
set search_path = ''
as $$
  select ct.* from core.contacts ct
  where ct.workspace_id = p_workspace_id
    and ct.id = coalesce(
      p_enrollment.contact_id,
      (select c.primary_contact_id from core.companies c where c.workspace_id = p_workspace_id and c.id = p_enrollment.company_id)
    )
$$;

create function private.enrollment_data(p_workspace_id uuid, p_enrollment core.enrollments)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(private.company_data(p_workspace_id, p_enrollment.company_id), '{}')
    || coalesce(private.contact_data(p_workspace_id, (private.recipient(p_workspace_id, p_enrollment)).id), '{}')
    || p_enrollment.attributes
$$;

create function private.stage_key(p_stage_id uuid)
returns text
language sql
stable
set search_path = ''
as $$ select key from core.stages where id = p_stage_id $$;

create function private.matching_rule(p_workspace_id uuid, p_enrollment core.enrollments)
returns core.qualification_rules
language sql
stable
set search_path = ''
as $$
  select r.* from core.qualification_rules r
  where r.workspace_id = p_workspace_id and r.campaign_id = p_enrollment.campaign_id
    and private.matches_condition(r.condition, private.enrollment_data(p_workspace_id, p_enrollment))
  order by r.position
  limit 1
$$;

create function private.apply_qualification(p_workspace_id uuid, p_enrollment_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_rule core.qualification_rules := private.matching_rule(p_workspace_id, private.load_enrollment(p_workspace_id, p_enrollment_id));
begin
  if v_rule.id is not null then
    update core.enrollments set stage_id = v_rule.stage_id, outcome_reason = v_rule.outcome_reason
    where workspace_id = p_workspace_id and id = p_enrollment_id;
  end if;
end;
$$;

create function private.enroll_one(
  p_workspace_id uuid,
  p_campaign core.campaigns,
  p_company_id uuid,
  p_contact_id uuid,
  p_source text
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
  v_enrollment core.enrollments;
begin
  insert into core.enrollments (workspace_id, campaign_id, company_id, contact_id, pipeline_id, stage_id, source)
  values (
    p_workspace_id, p_campaign.id, p_company_id, p_contact_id, p_campaign.pipeline_id,
    private.first_stage(p_workspace_id, p_campaign.pipeline_id), p_source
  )
  on conflict do nothing
  returning id into v_id;
  if v_id is null then
    return null;
  end if;
  perform private.apply_qualification(p_workspace_id, v_id);
  select * into v_enrollment from core.enrollments where id = v_id;
  if v_enrollment.company_id is not null and not exists (
    select 1 from core.crawl_runs r join core.presences p on p.workspace_id = r.workspace_id and p.id = r.presence_id
    where p.workspace_id = p_workspace_id and p.company_id = v_enrollment.company_id
  ) then
    perform private.queue_crawl(p_workspace_id, array[v_enrollment.company_id], p_campaign.scrape_profile_id);
  end if;
  perform private.record_activity(
    p_workspace_id, 'enrollment.created',
    private.enrollment_subject(v_enrollment),
    jsonb_build_object(
      'enrollment_id', v_id, 'campaign_id', p_campaign.id, 'company_id', v_enrollment.company_id,
      'contact_id', v_enrollment.contact_id, 'stage_key', private.stage_key(v_enrollment.stage_id),
      'outcome_reason', v_enrollment.outcome_reason, 'source', p_source
    )
  );
  return v_id;
end;
$$;

create function private.enroll(
  p_workspace_id uuid,
  p_campaign_id uuid,
  p_company_ids uuid[],
  p_contact_ids uuid[],
  p_source text
)
returns setof uuid
language plpgsql
set search_path = ''
as $$
declare
  v_campaign core.campaigns;
  v_id uuid;
  v_new uuid;
begin
  select * into v_campaign from core.campaigns where workspace_id = p_workspace_id and id = p_campaign_id;
  if v_campaign.id is null then
    perform private.not_found('campaign_not_found');
  end if;
  if v_campaign.archived_at is not null or v_campaign.status = 'finished' then
    perform private.invalid('campaign_closed');
  end if;
  if private.first_stage(p_workspace_id, v_campaign.pipeline_id) is null then
    perform private.invalid('pipeline_has_no_open_stage');
  end if;
  foreach v_id in array coalesce(p_company_ids, '{}') loop
    perform private.require_subject(p_workspace_id, 'company', v_id);
    v_new := private.enroll_one(p_workspace_id, v_campaign, v_id, null, p_source);
    if v_new is not null then
      return next v_new;
    end if;
  end loop;
  foreach v_id in array coalesce(p_contact_ids, '{}') loop
    perform private.require_subject(p_workspace_id, 'contact', v_id);
    v_new := private.enroll_one(p_workspace_id, v_campaign, null, v_id, p_source);
    if v_new is not null then
      return next v_new;
    end if;
  end loop;
end;
$$;

create function api_v1.enroll(
  p_campaign_id uuid,
  p_company_ids uuid[] default null,
  p_contact_ids uuid[] default null,
  p_source text default 'manual'
)
returns setof uuid
language sql
security definer
set search_path = ''
begin atomic
  select private.enroll(private.user_workspace(), p_campaign_id, p_company_ids, p_contact_ids, p_source);
end;

create function private.load_enrollment(p_workspace_id uuid, p_enrollment_id uuid)
returns core.enrollments
language plpgsql
stable
set search_path = ''
as $$
declare
  v_enrollment core.enrollments;
begin
  select * into v_enrollment from core.enrollments where workspace_id = p_workspace_id and id = p_enrollment_id;
  if v_enrollment.id is null then
    perform private.not_found('enrollment_not_found');
  end if;
  return v_enrollment;
end;
$$;

create function private.change_enrollment_stage(
  p_workspace_id uuid,
  p_enrollment core.enrollments,
  p_stage_key text,
  p_reason text
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_stage core.stages := private.stage_by_key(p_workspace_id, p_enrollment.pipeline_id, p_stage_key);
begin
  if v_stage.id = p_enrollment.stage_id and p_reason is not distinct from p_enrollment.outcome_reason then
    return;
  end if;
  update core.enrollments
  set stage_id = v_stage.id,
      outcome_reason = p_reason,
      next_action_at = case when v_stage.kind = 'open' then next_action_at end
  where workspace_id = p_workspace_id and id = p_enrollment.id;
  perform private.record_activity(
    p_workspace_id, 'enrollment.stage_changed',
    private.enrollment_subject(p_enrollment),
    jsonb_build_object(
      'enrollment_id', p_enrollment.id, 'campaign_id', p_enrollment.campaign_id,
      'from_stage_key', private.stage_key(p_enrollment.stage_id), 'to_stage_key', v_stage.key, 'reason', p_reason
    )
  );
end;
$$;

create function private.apply_campaign_stage(p_workspace_id uuid, p_enrollment_id uuid, p_setting text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_enrollment core.enrollments;
  v_stage_key text;
begin
  if p_enrollment_id is null then
    return;
  end if;
  v_enrollment := private.load_enrollment(p_workspace_id, p_enrollment_id);
  select c.settings ->> p_setting into v_stage_key from core.campaigns c
  where c.workspace_id = p_workspace_id and c.id = v_enrollment.campaign_id;
  if v_stage_key is not null and exists (
    select 1 from core.stages cur
    join core.stages target on target.workspace_id = cur.workspace_id and target.pipeline_id = cur.pipeline_id and target.key = v_stage_key
    where cur.workspace_id = p_workspace_id and cur.id = v_enrollment.stage_id and cur.kind = 'open' and target.position > cur.position
  ) then
    perform private.change_enrollment_stage(p_workspace_id, v_enrollment, v_stage_key, v_enrollment.outcome_reason);
  end if;
end;
$$;

create function api_v1.move_stage(p_enrollment_id uuid, p_stage_key text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
begin
  perform private.change_enrollment_stage(v_workspace_id, private.load_enrollment(v_workspace_id, p_enrollment_id), p_stage_key, p_reason);
end;
$$;

create function private.next_step(p_workspace_id uuid, p_enrollment core.enrollments, p_channel text default null)
returns core.sequence_steps
language sql
stable
set search_path = ''
as $$
  select s.* from core.sequence_steps s
  where s.workspace_id = p_workspace_id
    and s.campaign_id = p_enrollment.campaign_id
    and (p_channel is null or s.channel = p_channel)
    and s.position > coalesce((select c.position from core.sequence_steps c where c.id = p_enrollment.current_step_id), -1)
  order by s.position
  limit 1
$$;

create function private.active_template(p_workspace_id uuid, p_template_id uuid)
returns core.templates
language plpgsql
stable
set search_path = ''
as $$
declare
  v_template core.templates;
begin
  select a.* into v_template
  from core.templates t
  join core.templates a on a.workspace_id = t.workspace_id and a.key = t.key and a.active
  where t.workspace_id = p_workspace_id and t.id = p_template_id;
  if v_template.id is null then
    perform private.invalid('no_active_template');
  end if;
  return v_template;
end;
$$;

create function private.render_message(
  p_workspace_id uuid,
  p_enrollment core.enrollments,
  p_template core.templates,
  p_sender core.sender_identities,
  out subject text,
  out body text
)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_data jsonb := private.enrollment_data(p_workspace_id, p_enrollment)
    || jsonb_strip_nulls(jsonb_build_object('sender_name', p_sender.display_name, 'sender_email', p_sender.email));
  v_missing text[] := private.missing_placeholders(array[p_template.subject, p_template.body], v_data);
begin
  if cardinality(v_missing) > 0 then
    perform private.invalid('empty_placeholder', array_to_string(v_missing, ','));
  end if;
  subject := private.fill_placeholders(p_template.subject, v_data);
  body := private.fill_placeholders(p_template.body, v_data);
end;
$$;

create function private.draft_step(p_workspace_id uuid, p_enrollment core.enrollments, p_step_id uuid)
returns core.sequence_steps
language plpgsql
stable
set search_path = ''
as $$
declare
  v_step core.sequence_steps;
begin
  if p_step_id is null then
    v_step := private.next_step(p_workspace_id, p_enrollment, 'email');
  else
    select * into v_step from core.sequence_steps
    where workspace_id = p_workspace_id and id = p_step_id and campaign_id = p_enrollment.campaign_id;
  end if;
  if v_step.id is null or v_step.channel <> 'email' then
    perform private.invalid('no_email_step');
  end if;
  return v_step;
end;
$$;

create function private.draft_message(p_workspace_id uuid, p_enrollment_id uuid, p_step_id uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_enrollment core.enrollments := private.load_enrollment(p_workspace_id, p_enrollment_id);
  v_step core.sequence_steps := private.draft_step(p_workspace_id, v_enrollment, p_step_id);
  v_template core.templates;
  v_sender core.sender_identities;
  v_contact core.contacts;
  v_rendered record;
  v_message core.messages;
begin
  select * into v_message from core.messages
  where workspace_id = p_workspace_id and enrollment_id = p_enrollment_id and step_id = v_step.id
    and status in ('draft', 'approved', 'scheduled', 'sent');
  if v_message.id is not null then
    return v_message.id;
  end if;
  v_template := private.active_template(p_workspace_id, v_step.template_id);
  v_contact := private.recipient(p_workspace_id, v_enrollment);
  perform private.require_contactable(p_workspace_id, v_contact.email::text, v_contact.phone_e164, v_enrollment.company_id);
  select si.* into v_sender from core.sender_identities si
  join core.campaigns c on c.workspace_id = si.workspace_id and c.sender_identity_id = si.id
  where c.workspace_id = p_workspace_id and c.id = v_enrollment.campaign_id;
  v_rendered := private.render_message(p_workspace_id, v_enrollment, v_template, v_sender);
  insert into core.messages (
    workspace_id, enrollment_id, contact_id, sender_identity_id, step_id, template_id, direction, status, to_email, subject, body
  )
  values (
    p_workspace_id, p_enrollment_id, v_contact.id, v_sender.id, v_step.id, v_template.id, 'out', 'draft', v_contact.email,
    v_rendered.subject, v_rendered.body
  )
  on conflict (workspace_id, enrollment_id, step_id) where direction = 'out' and status in ('draft', 'approved', 'scheduled', 'sent')
  do nothing
  returning * into v_message;
  if v_message.id is null then
    return (select m.id from core.messages m
            where m.workspace_id = p_workspace_id and m.enrollment_id = p_enrollment_id and m.step_id = v_step.id
              and m.direction = 'out' and m.status in ('draft', 'approved', 'scheduled', 'sent'));
  end if;
  perform private.record_activity(
    p_workspace_id, 'message.drafted', private.message_subject(v_message),
    jsonb_build_object('message_id', v_message.id, 'enrollment_id', p_enrollment_id, 'step_id', v_step.id, 'template_id', v_template.id)
  );
  return v_message.id;
end;
$$;

create function api_v1.draft_message(p_enrollment_id uuid, p_step_id uuid default null)
returns uuid
language sql
security definer
set search_path = ''
begin atomic
  select private.draft_message(private.user_workspace(), p_enrollment_id, p_step_id);
end;

create function private.load_outgoing(p_workspace_id uuid, p_message_id uuid, p_statuses text[])
returns core.messages
language plpgsql
stable
set search_path = ''
as $$
declare
  v_message core.messages;
begin
  select * into v_message from core.messages where workspace_id = p_workspace_id and id = p_message_id;
  if v_message.id is null then
    perform private.not_found('message_not_found');
  end if;
  if v_message.direction <> 'out' or not v_message.status = any (p_statuses) then
    perform private.invalid('message_status_conflict', v_message.status);
  end if;
  return v_message;
end;
$$;

create function private.require_deliverable(p_workspace_id uuid, p_message core.messages)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_message.sender_identity_id is null then
    perform private.invalid('sender_identity_required');
  end if;
  perform private.require_contactable(
    p_workspace_id, p_message.to_email::text,
    (select c.phone_e164 from core.contacts c where c.workspace_id = p_workspace_id and c.id = p_message.contact_id),
    p_message.company_id
  );
end;
$$;

create function private.cancel_send_jobs(p_workspace_id uuid, p_message_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from core.jobs
    where workspace_id = p_workspace_id and kind = 'send' and status = 'running' and payload ->> 'message_id' = p_message_id::text
  ) then
    perform private.conflict('send_in_progress');
  end if;
  update core.jobs set status = 'cancelled'
  where workspace_id = p_workspace_id and kind = 'send' and status = 'queued' and payload ->> 'message_id' = p_message_id::text;
end;
$$;

create function private.request_delivery(
  p_workspace_id uuid,
  p_message_id uuid,
  p_delivery text,
  p_send_at timestamptz
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_message core.messages := private.load_outgoing(p_workspace_id, p_message_id, array['draft', 'approved', 'scheduled']);
  v_action text := private.send_action(p_delivery);
begin
  perform private.require_deliverable(p_workspace_id, v_message);
  perform private.cancel_send_jobs(p_workspace_id, p_message_id);
  update core.messages
  set delivery = p_delivery,
      status = case when p_delivery = 'gmail_draft' then 'approved' else 'scheduled' end,
      approved_at = coalesce(approved_at, now()),
      scheduled_at = case when p_delivery = 'gmail_draft' then null else p_send_at end
  where workspace_id = p_workspace_id and id = p_message_id;
  perform private.enqueue_job(
    p_workspace_id, 'send', private.job_key('send', p_message_id::text),
    p_payload => jsonb_build_object('message_id', p_message_id, 'action', v_action),
    p_company_id => v_message.company_id,
    p_run_after => coalesce(p_send_at, now())
  );
end;
$$;

create function api_v1.create_gmail_draft(p_message_id uuid)
returns void
language sql
security definer
set search_path = ''
begin atomic
  select private.request_delivery(private.user_workspace(), p_message_id, 'gmail_draft', null);
end;

create function api_v1.send_now(p_message_id uuid)
returns void
language sql
security definer
set search_path = ''
begin atomic
  select private.request_delivery(private.user_workspace(), p_message_id, 'app_send', now());
end;

create function api_v1.schedule_message(p_message_id uuid, p_send_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
begin
  if p_send_at is null or p_send_at < now() then
    perform private.invalid('send_at_in_past');
  end if;
  perform private.request_delivery(v_workspace_id, p_message_id, 'app_send', p_send_at);
end;
$$;

create function api_v1.unschedule_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
begin
  perform private.load_outgoing(v_workspace_id, p_message_id, array['scheduled']);
  perform private.cancel_send_jobs(v_workspace_id, p_message_id);
  update core.messages set status = 'approved', scheduled_at = null, delivery = null
  where workspace_id = v_workspace_id and id = p_message_id;
end;
$$;

create function private.scheduled_send_at(p_campaign core.campaigns)
returns timestamptz
language sql
stable
set search_path = ''
as $$ select now() + make_interval(mins => coalesce((p_campaign.settings ->> 'send_delay_minutes')::integer, 0)) $$;

create function private.deliver_by_campaign(p_workspace_id uuid, p_message_id uuid, p_campaign core.campaigns)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_campaign.default_send_mode = 'scheduled' then
    perform private.request_delivery(p_workspace_id, p_message_id, 'app_send', private.scheduled_send_at(p_campaign));
  else
    perform private.request_delivery(p_workspace_id, p_message_id, 'gmail_draft', null);
  end if;
end;
$$;

create function api_v1.approve_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_message core.messages := private.load_outgoing(v_workspace_id, p_message_id, array['draft']);
  v_campaign core.campaigns;
begin
  select c.* into v_campaign from core.enrollments e join core.campaigns c on c.workspace_id = e.workspace_id and c.id = e.campaign_id
  where e.workspace_id = v_workspace_id and e.id = v_message.enrollment_id;
  if v_campaign.id is not null then
    perform private.deliver_by_campaign(v_workspace_id, p_message_id, v_campaign);
  else
    update core.messages set status = 'approved', approved_at = now() where workspace_id = v_workspace_id and id = p_message_id;
  end if;
end;
$$;

create function private.sequence_active(p_workspace_id uuid, p_enrollment core.enrollments)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from core.stages s where s.id = p_enrollment.stage_id and s.kind = 'open')
    and not exists (
      select 1 from core.messages m
      where m.workspace_id = p_workspace_id and m.enrollment_id = p_enrollment.id and m.direction = 'in'
    )
$$;

create function private.send_action(p_delivery text)
returns text
language sql
immutable
set search_path = ''
as $$ select case p_delivery when 'gmail_draft' then 'create_draft' when 'app_send' then 'send' end $$;

create function private.record_sent(p_workspace_id uuid, p_message_id uuid, p_sent_at timestamptz)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_message core.messages;
  v_enrollment core.enrollments;
  v_next core.sequence_steps;
begin
  update core.messages set status = 'sent', sent_at = coalesce(p_sent_at, now()), scheduled_at = null
  where workspace_id = p_workspace_id and id = p_message_id
  returning * into v_message;
  perform private.record_activity(
    p_workspace_id, 'message.sent',
    private.message_subject(v_message),
    jsonb_build_object('message_id', p_message_id, 'enrollment_id', v_message.enrollment_id, 'delivery', v_message.delivery, 'sent_at', v_message.sent_at)
  );
  if v_message.enrollment_id is null then
    return;
  end if;
  v_enrollment := private.load_enrollment(p_workspace_id, v_message.enrollment_id);
  if v_message.step_id is not null then
    update core.enrollments set current_step_id = v_message.step_id
    where workspace_id = p_workspace_id and id = v_enrollment.id
    returning * into v_enrollment;
  end if;
  v_next := private.next_step(p_workspace_id, v_enrollment);
  update core.enrollments
  set next_action_at = case
    when v_next.id is null or not private.sequence_active(p_workspace_id, v_enrollment) then null
    else v_message.sent_at + make_interval(days => v_next.delay_days)
  end
  where workspace_id = p_workspace_id and id = v_enrollment.id;
  perform private.apply_campaign_stage(p_workspace_id, v_enrollment.id, 'stage_on_sent');
end;
$$;

create function api_v1.mark_sent(p_message_id uuid, p_sent_at timestamptz default now())
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
begin
  perform private.load_outgoing(v_workspace_id, p_message_id, array['draft', 'approved', 'scheduled']);
  perform private.cancel_send_jobs(v_workspace_id, p_message_id);
  perform private.record_sent(v_workspace_id, p_message_id, p_sent_at);
end;
$$;

create function private.sales_pipeline(p_workspace_id uuid, p_pipeline_id uuid)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_ids uuid[] := array(select id from core.pipelines where workspace_id = p_workspace_id and kind = 'sales');
begin
  if p_pipeline_id is not null then
    perform private.require_row(p_workspace_id, 'pipelines', p_pipeline_id, 'pipeline_not_found');
    return p_pipeline_id;
  end if;
  if cardinality(v_ids) <> 1 then
    perform private.invalid('pipeline_required');
  end if;
  return v_ids[1];
end;
$$;

create function private.deal_subject(p_deal core.deals)
returns jsonb
language sql
immutable
set search_path = ''
as $$ select jsonb_build_object('deal_id', p_deal.id, 'company_id', p_deal.company_id) $$;

create function api_v1.create_deal(p_enrollment_id uuid, p_company_id uuid, p_values jsonb default '{}')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_values jsonb := coalesce(p_values, '{}');
  v_enrollment core.enrollments;
  v_company_id uuid := p_company_id;
  v_pipeline_id uuid;
  v_deal core.deals;
begin
  if p_enrollment_id is not null then
    v_enrollment := private.load_enrollment(v_workspace_id, p_enrollment_id);
    v_company_id := coalesce(v_company_id, v_enrollment.company_id);
  end if;
  if v_company_id is null then
    perform private.invalid('company_required');
  end if;
  perform private.require_subject(v_workspace_id, 'company', v_company_id);
  v_pipeline_id := private.sales_pipeline(v_workspace_id, (v_values ->> 'pipeline_id')::uuid);
  if coalesce(v_values ->> 'name', (select name from core.companies where id = v_company_id)) is null then
    perform private.invalid('deal_name_required');
  end if;
  if v_values ->> 'contact_id' is not null and not exists (
    select 1 from core.contacts c where c.workspace_id = v_workspace_id and c.id = (v_values ->> 'contact_id')::uuid and c.company_id = v_company_id
  ) then
    perform private.invalid('contact_not_in_company');
  end if;
  if private.first_stage(v_workspace_id, v_pipeline_id) is null then
    perform private.invalid('pipeline_has_no_open_stage');
  end if;
  insert into core.deals (workspace_id, company_id, contact_id, enrollment_id, pipeline_id, stage_id, name, value, currency, expected_close, owner_id)
  values (
    v_workspace_id, v_company_id,
    coalesce((v_values ->> 'contact_id')::uuid, v_enrollment.contact_id),
    p_enrollment_id, v_pipeline_id, private.first_stage(v_workspace_id, v_pipeline_id),
    coalesce(v_values ->> 'name', (select name from core.companies where id = v_company_id)),
    (v_values ->> 'value')::numeric, v_values ->> 'currency', (v_values ->> 'expected_close')::date,
    (v_values ->> 'owner_id')::uuid
  )
  returning * into v_deal;
  if v_values ? 'fields' then
    perform private.write_fields(v_workspace_id, 'deal', v_deal.id, v_values -> 'fields', 'manual');
  end if;
  perform private.record_activity(v_workspace_id, 'deal.created', private.deal_subject(v_deal),
    jsonb_build_object('deal_id', v_deal.id, 'company_id', v_company_id, 'enrollment_id', p_enrollment_id,
      'stage_key', private.stage_key(v_deal.stage_id), 'value', v_deal.value, 'currency', v_deal.currency));
  perform private.apply_campaign_stage(v_workspace_id, p_enrollment_id, 'stage_on_deal');
  return v_deal.id;
end;
$$;

create function private.load_deal(p_workspace_id uuid, p_deal_id uuid)
returns core.deals
language plpgsql
stable
set search_path = ''
as $$
declare
  v_deal core.deals;
begin
  select * into v_deal from core.deals where workspace_id = p_workspace_id and id = p_deal_id;
  if v_deal.id is null then
    perform private.not_found('deal_not_found');
  end if;
  return v_deal;
end;
$$;

create function api_v1.move_deal(p_deal_id uuid, p_stage_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_deal core.deals := private.load_deal(v_workspace_id, p_deal_id);
  v_stage core.stages := private.stage_by_key(v_workspace_id, v_deal.pipeline_id, p_stage_key);
begin
  if v_stage.kind <> 'open' then
    perform private.invalid('use_close_deal');
  end if;
  if v_stage.id = v_deal.stage_id then
    return;
  end if;
  update core.deals set stage_id = v_stage.id, closed_at = null, outcome_reason = null
  where workspace_id = v_workspace_id and id = p_deal_id;
  perform private.record_activity(v_workspace_id, 'deal.stage_changed', private.deal_subject(v_deal),
    jsonb_build_object('deal_id', p_deal_id, 'from_stage_key', private.stage_key(v_deal.stage_id), 'to_stage_key', v_stage.key));
end;
$$;

create function api_v1.close_deal(p_deal_id uuid, p_won boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_deal core.deals := private.load_deal(v_workspace_id, p_deal_id);
  v_stage_id uuid;
begin
  if p_won is null then
    perform private.invalid('won_required');
  end if;
  select id into v_stage_id from core.stages
  where workspace_id = v_workspace_id and pipeline_id = v_deal.pipeline_id and kind = case when p_won then 'won' else 'lost' end
  order by position limit 1;
  if v_stage_id is null then
    perform private.invalid('no_closing_stage');
  end if;
  update core.deals set stage_id = v_stage_id, closed_at = now(), outcome_reason = p_reason
  where workspace_id = v_workspace_id and id = p_deal_id;
  perform private.record_activity(v_workspace_id, 'deal.closed', private.deal_subject(v_deal),
    jsonb_build_object('deal_id', p_deal_id, 'won', p_won, 'reason', p_reason, 'stage_key', private.stage_key(v_stage_id)));
end;
$$;
