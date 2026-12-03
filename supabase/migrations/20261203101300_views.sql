create view api_v1.companies with (security_invoker = on) as
select
  c.id, c.name, c.legal_name, c.country::text as country, c.tax_no, c.reg_no, c.phone, c.address, c.attributes, c.source,
  c.owner_id, c.primary_contact_id, pc.full_name as primary_contact_name, pc.email as primary_contact_email,
  (select p.identifier_norm from core.presences p
   where p.workspace_id = c.workspace_id and p.company_id = c.id and p.kind = 'domain'
   order by p.created_at limit 1) as domain,
  (select max(a.created_at) from core.activities a where a.workspace_id = c.workspace_id and a.company_id = c.id) as last_activity_at,
  c.archived_at, c.created_at, c.updated_at
from core.companies c
left join core.contacts pc on pc.workspace_id = c.workspace_id and pc.id = c.primary_contact_id
where c.merged_into_id is null;

create view api_v1.contacts with (security_invoker = on) as
select
  ct.id, ct.company_id, co.name as company_name, ct.kind, ct.full_name, ct.role, ct.email, ct.phone_e164,
  ct.email_status, ct.source, ct.attributes, (co.primary_contact_id = ct.id) as is_primary,
  ct.archived_at, ct.created_at, ct.updated_at
from core.contacts ct
left join core.companies co on co.workspace_id = ct.workspace_id and co.id = ct.company_id
where ct.merged_into_id is null;

create view api_v1.company_detail with (security_invoker = on) as
select
  c.id, c.name, c.legal_name, c.country::text as country, c.tax_no, c.reg_no, c.phone, c.address, c.attributes, c.source,
  c.owner_id, c.primary_contact_id, c.archived_at, c.created_at, c.updated_at,
  coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'identifier', p.identifier_norm, 'url', p.url, 'contact_id', p.contact_id) order by p.created_at)
    from core.presences p where p.workspace_id = c.workspace_id and p.company_id = c.id
  ), '[]') as presences,
  coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', ct.id, 'kind', ct.kind, 'full_name', ct.full_name, 'role', ct.role, 'email', ct.email,
      'phone_e164', ct.phone_e164, 'email_status', ct.email_status, 'archived_at', ct.archived_at
    ) order by ct.created_at)
    from core.contacts ct where ct.workspace_id = c.workspace_id and ct.company_id = c.id and ct.merged_into_id is null
  ), '[]') as contacts,
  coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id, 'campaign_id', e.campaign_id, 'campaign_name', cp.name, 'stage_key', s.key::text, 'stage_label', s.label,
      'outcome_reason', e.outcome_reason, 'next_action_at', e.next_action_at
    ) order by e.created_at)
    from core.enrollments e
    join core.campaigns cp on cp.workspace_id = e.workspace_id and cp.id = e.campaign_id
    join core.stages s on s.workspace_id = e.workspace_id and s.id = e.stage_id
    where e.workspace_id = c.workspace_id and e.company_id = c.id
  ), '[]') as enrollments,
  coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'name', d.name, 'stage_key', s.key::text, 'stage_label', s.label, 'stage_kind', s.kind,
      'value', d.value, 'currency', d.currency, 'closed_at', d.closed_at
    ) order by d.created_at)
    from core.deals d join core.stages s on s.workspace_id = d.workspace_id and s.id = d.stage_id
    where d.workspace_id = c.workspace_id and d.company_id = c.id
  ), '[]') as deals,
  (
    select jsonb_build_object(
      'id', r.id, 'status', r.status, 'finished_at', r.finished_at, 'signals', r.signals,
      'screenshots', r.screenshots, 'stats', r.stats
    )
    from core.crawl_runs r
    join core.presences p on p.workspace_id = r.workspace_id and p.id = r.presence_id
    where r.workspace_id = c.workspace_id and p.company_id = c.id
    order by r.created_at desc
    limit 1
  ) as latest_crawl
from core.companies c
where c.merged_into_id is null;

create view api_v1.campaign_board with (security_invoker = on) as
select
  e.id, e.campaign_id, e.company_id, co.name as company_name,
  (select p.identifier_norm from core.presences p
   where p.workspace_id = e.workspace_id and p.company_id = e.company_id and p.kind = 'domain'
   order by p.created_at limit 1) as domain,
  coalesce(e.contact_id, co.primary_contact_id) as contact_id, ct.full_name as contact_name, ct.email as contact_email,
  e.stage_id, s.key::text as stage_key, s.label as stage_label, s.position as stage_position, s.kind as stage_kind,
  e.outcome_reason, e.current_step_id, e.next_action_at, e.owner_id, e.source, e.attributes,
  co.attributes as company_attributes, e.created_at, e.updated_at
from core.enrollments e
join core.stages s on s.workspace_id = e.workspace_id and s.id = e.stage_id
left join core.companies co on co.workspace_id = e.workspace_id and co.id = e.company_id
left join core.contacts ct on ct.workspace_id = e.workspace_id and ct.id = coalesce(e.contact_id, co.primary_contact_id);

create view api_v1.enrollment_detail with (security_invoker = on) as
select
  b.*,
  coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id, 'direction', m.direction, 'status', m.status, 'delivery', m.delivery, 'subject', m.subject,
      'to_email', m.to_email, 'scheduled_at', m.scheduled_at, 'sent_at', m.sent_at, 'created_at', m.created_at
    ) order by m.created_at)
    from core.messages m where m.workspace_id = e.workspace_id and m.enrollment_id = e.id
  ), '[]') as messages,
  coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'due_at', t.due_at, 'done_at', t.done_at, 'notes', t.notes) order by t.due_at)
    from core.tasks t where t.workspace_id = e.workspace_id and t.enrollment_id = e.id
  ), '[]') as tasks,
  coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'type', a.type, 'payload', a.payload, 'actor_kind', a.actor_kind, 'created_at', a.created_at) order by a.created_at desc)
    from core.activities a where a.workspace_id = e.workspace_id and a.enrollment_id = e.id
  ), '[]') as timeline
from api_v1.campaign_board b
join core.enrollments e on e.id = b.id;

create view api_v1.deal_board with (security_invoker = on) as
select
  d.id, d.company_id, co.name as company_name, d.contact_id, d.enrollment_id, d.pipeline_id, d.stage_id,
  s.key::text as stage_key, s.label as stage_label, s.position as stage_position, s.kind as stage_kind,
  d.name, d.value, d.currency, d.expected_close, d.closed_at, d.outcome_reason, d.owner_id, d.attributes,
  d.created_at, d.updated_at
from core.deals d
join core.stages s on s.workspace_id = d.workspace_id and s.id = d.stage_id
join core.companies co on co.workspace_id = d.workspace_id and co.id = d.company_id;

create view api_v1.inbox with (security_invoker = on) as
select
  m.id, m.enrollment_id, e.campaign_id, m.company_id, co.name as company_name, m.contact_id, ct.full_name as contact_name,
  m.sender_identity_id, si.email as sender_email, m.step_id, m.template_id, m.direction, m.delivery, m.status,
  m.to_email, m.subject, m.body, m.thread_id, m.scheduled_at, m.approved_at, m.sent_at, m.created_at, m.updated_at
from core.messages m
left join core.enrollments e on e.workspace_id = m.workspace_id and e.id = m.enrollment_id
left join core.companies co on co.workspace_id = m.workspace_id and co.id = m.company_id
left join core.contacts ct on ct.workspace_id = m.workspace_id and ct.id = m.contact_id
left join core.sender_identities si on si.workspace_id = m.workspace_id and si.id = m.sender_identity_id;

create view api_v1.my_tasks with (security_invoker = on) as
select
  t.id, t.kind, t.due_at, t.notes, t.owner_id, (t.owner_id = (select auth.uid())) as is_mine,
  t.company_id, co.name as company_name, t.contact_id, ct.full_name as contact_name, t.enrollment_id, t.deal_id,
  t.step_id, t.created_at
from core.tasks t
left join core.companies co on co.workspace_id = t.workspace_id and co.id = t.company_id
left join core.contacts ct on ct.workspace_id = t.workspace_id and ct.id = t.contact_id
where t.done_at is null;

create view api_v1.timeline with (security_invoker = on) as
select a.id, a.company_id, a.contact_id, a.enrollment_id, a.deal_id, a.type, a.payload, a.actor_kind, a.actor_user_id, a.created_at
from core.activities a;

create view api_v1.facts with (security_invoker = on) as
select
  f.id, private.fact_entity(f) as entity, coalesce(f.company_id, f.contact_id, f.enrollment_id, f.deal_id) as subject_id,
  f.field_key::text as field_key, f.value, f.source, f.priority, f.enricher_id, f.crawl_run_id, f.source_url, f.observed_at, f.retracted_at, f.created_at
from core.facts f;

create view api_v1.crawl_runs with (security_invoker = on) as
select
  r.id, p.company_id, r.presence_id, p.identifier_norm as identifier, r.job_id, r.scrape_profile_id, r.status, r.error,
  r.signals, r.extracts, r.stats, r.screenshots, r.raw_bytes, r.started_at, r.finished_at, r.created_at
from core.crawl_runs r
join core.presences p on p.workspace_id = r.workspace_id and p.id = r.presence_id;

create view api_v1.jobs with (security_invoker = on) as
select
  j.id, j.kind, j.status, j.company_id, j.presence_id, j.enricher_id, j.scrape_profile_id, j.payload, j.result,
  j.priority, j.attempts, j.max_attempts, j.run_after, j.locked_until, j.last_error, j.created_at, j.updated_at
from core.jobs j;

create view api_v1.field_definitions with (security_invoker = on) as
select id, campaign_id, entity, key::text as key, label, type, options, created_at, updated_at from core.field_definitions;

create view api_v1.pipelines with (security_invoker = on) as
select id, name, kind, created_at, updated_at from core.pipelines;

create view api_v1.stages with (security_invoker = on) as
select id, pipeline_id, key::text as key, label, position, kind, created_at, updated_at from core.stages;

create view api_v1.campaigns with (security_invoker = on) as
select
  c.id, c.name, c.status, c.pipeline_id, c.sender_identity_id, c.scrape_profile_id, c.default_send_mode, c.view, c.settings,
  c.archived_at, c.created_at, c.updated_at,
  (select count(*) from core.enrollments e where e.workspace_id = c.workspace_id and e.campaign_id = c.id) as enrolled_count,
  (select count(distinct e.id) from core.enrollments e
   join core.presences p on p.workspace_id = e.workspace_id and p.company_id = e.company_id
   join core.crawl_runs r on r.workspace_id = p.workspace_id and r.presence_id = p.id and r.status = 'done'
   where e.workspace_id = c.workspace_id and e.campaign_id = c.id) as crawled_count,
  (select count(distinct m.enrollment_id) from core.messages m join core.enrollments e on e.workspace_id = m.workspace_id and e.id = m.enrollment_id
   where e.workspace_id = c.workspace_id and e.campaign_id = c.id and m.status = 'sent') as contacted_count,
  (select count(distinct m.enrollment_id) from core.messages m join core.enrollments e on e.workspace_id = m.workspace_id and e.id = m.enrollment_id
   where e.workspace_id = c.workspace_id and e.campaign_id = c.id and m.direction = 'in') as replied_count,
  coalesce((
    select jsonb_object_agg(s.key, (select count(*) from core.enrollments e where e.workspace_id = c.workspace_id and e.campaign_id = c.id and e.stage_id = s.id))
    from core.stages s where s.workspace_id = c.workspace_id and s.pipeline_id = c.pipeline_id
  ), '{}') as stage_counts
from core.campaigns c;

create view api_v1.sequence_steps with (security_invoker = on) as
select id, campaign_id, position, channel, delay_days, template_id, created_at, updated_at from core.sequence_steps;

create view api_v1.templates with (security_invoker = on) as
select id, key, version, active, channel, subject, body, private.placeholders(coalesce(subject, '') || ' ' || body) as placeholders, created_at, updated_at
from core.templates;

create view api_v1.qualification_rules with (security_invoker = on) as
select id, campaign_id, position, condition, stage_id, outcome_reason, created_at, updated_at from core.qualification_rules;

create view api_v1.scrape_profiles with (security_invoker = on) as
select id, name, is_default, config, (select coalesce(array_agg(k order by k), '{}') from jsonb_object_keys(secret_refs) k) as secret_names, created_at, updated_at
from core.scrape_profiles;

create view api_v1.signals with (security_invoker = on) as
select s.id, s.name, s.field_definition_id, f.key::text as field_key, s.kind, s.value, s.target, s.fails_run, s.enabled, s.created_at, s.updated_at
from core.signals s
join core.field_definitions f on f.workspace_id = s.workspace_id and f.id = s.field_definition_id;

create view api_v1.enrichers with (security_invoker = on) as
select id, kind, name, config, writes, condition, refresh_after, "trigger", enabled, created_at, updated_at from core.enrichers;

create view api_v1.sender_identities with (security_invoker = on) as
select
  si.id, si.mail_account_id, ma.provider, ma.login_email, (ma.secret_ref is not null) as connected,
  si.email, si.display_name, si.signature_html, si.created_at, si.updated_at
from core.sender_identities si
join core.mail_accounts ma on ma.workspace_id = si.workspace_id and ma.id = si.mail_account_id;

create view api_v1.segments with (security_invoker = on) as
select
  s.id, s.name, s.kind, s.filter, s.view,
  (select count(*) from core.segment_members m where m.workspace_id = s.workspace_id and m.segment_id = s.id) as member_count,
  s.created_at, s.updated_at
from core.segments s;

create view api_v1.webhooks with (security_invoker = on) as
select id, event, filter, options, url, (secret_ref is not null) as has_secret, created_at, updated_at from core.webhooks;

create view api_v1.suppressions with (security_invoker = on) as
select id, kind, value, reason, created_at from core.suppressions;

create function private.member_email(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.email::text from auth.users u
  where u.id = p_user_id
    and exists (
      select 1 from core.members m
      where m.user_id = p_user_id and m.workspace_id in (select private.readable_workspaces())
    )
$$;

create view api_v1.members with (security_invoker = on) as
select m.workspace_id, m.user_id, private.member_email(m.user_id) as email, m.role, m.deactivated_at, m.created_at
from core.members m;

create function private.segment_company_ids(p_segment_id uuid)
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_segment core.segments;
begin
  select * into v_segment from core.segments where workspace_id = v_workspace_id and id = p_segment_id;
  if v_segment.id is null then
    perform private.not_found('segment_not_found');
  end if;
  if v_segment.kind = 'static' then
    return query select m.company_id from core.segment_members m where m.workspace_id = v_workspace_id and m.segment_id = p_segment_id;
  else
    return query
      select c.id from core.companies c
      where c.workspace_id = v_workspace_id and c.merged_into_id is null and c.archived_at is null
        and private.matches_condition(v_segment.filter, private.company_data(v_workspace_id, c.id));
  end if;
end;
$$;

create function api_v1.segment_companies(p_segment_id uuid)
returns setof api_v1.companies
language sql
stable
set search_path = ''
as $$
  select c.* from api_v1.companies c where c.id in (select private.segment_company_ids(p_segment_id))
$$;

grant execute on function
  private.fact_entity(core.facts),
  private.placeholders(text),
  private.member_email(uuid),
  private.segment_company_ids(uuid)
to authenticated;

grant execute on all functions in schema api_v1 to authenticated;
grant select on all tables in schema api_v1 to authenticated;
