alter table core.stages add column is_automatic boolean not null default false;

create or replace view api_v1.stages with (security_invoker = on) as
select id, pipeline_id, key::text as key, label, position, kind, created_at, updated_at, is_automatic from core.stages;

create or replace function api_v1.save_pipeline(p_values jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_values jsonb := private.require_object(p_values);
  v_id uuid := coalesce((v_values ->> 'id')::uuid, (select x.id from core.pipelines x where x.workspace_id = v_workspace_id and x.name = v_values ->> 'name'));
  v_stage jsonb;
  v_position integer := 0;
  v_keys text[] := '{}';
begin
  if v_id is null and (coalesce(btrim(v_values ->> 'name'), '') = '' or not coalesce(v_values ->> 'kind' = any (private.pipeline_kinds()), false)) then
    perform private.invalid('invalid_pipeline');
  end if;
  if v_id is null then
    insert into core.pipelines (workspace_id, name, kind)
    values (v_workspace_id, v_values ->> 'name', v_values ->> 'kind')
    returning id into v_id;
  else
    perform private.require_row(v_workspace_id, 'pipelines', v_id, 'pipeline_not_found');
    update core.pipelines set name = coalesce(v_values ->> 'name', name), kind = coalesce(v_values ->> 'kind', kind)
    where workspace_id = v_workspace_id and id = v_id;
  end if;
  if v_values ? 'stages' then
    set constraints all deferred;
    for v_stage in select jsonb_array_elements(private.require_array(v_values -> 'stages')) loop
      if not pg_input_is_valid(coalesce(v_stage ->> 'key', ''), 'core.field_key') then
        perform private.invalid('invalid_stage_key', v_stage ->> 'key');
      end if;
      if not coalesce(coalesce(v_stage ->> 'kind', 'open') = any (private.stage_kinds()), false) then
        perform private.invalid('invalid_stage_kind', v_stage ->> 'kind');
      end if;
      if coalesce(nullif(jsonb_typeof(v_stage -> 'is_automatic'), 'null'), 'boolean') <> 'boolean' then
        perform private.invalid('invalid_stage_automatic', v_stage ->> 'key');
      end if;
      insert into core.stages (workspace_id, pipeline_id, key, label, position, kind, is_automatic)
      values (
        v_workspace_id, v_id, v_stage ->> 'key', coalesce(v_stage ->> 'label', v_stage ->> 'key'), v_position,
        coalesce(v_stage ->> 'kind', 'open'), coalesce((v_stage ->> 'is_automatic')::boolean, false)
      )
      on conflict (workspace_id, pipeline_id, key)
      do update set label = excluded.label, position = excluded.position, kind = excluded.kind, is_automatic = excluded.is_automatic;
      v_keys := v_keys || (v_stage ->> 'key');
      v_position := v_position + 1;
    end loop;
    begin
      delete from core.stages where workspace_id = v_workspace_id and pipeline_id = v_id and not key = any (v_keys);
      set constraints all immediate;
    exception
      when foreign_key_violation then
        perform private.invalid('stage_in_use');
    end;
  end if;
  return v_id;
end;
$$;

create function private.rule_managed_stage(p_workspace_id uuid, p_pipeline_id uuid, p_stage_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_stage_id = private.first_stage(p_workspace_id, p_pipeline_id)
    or exists (select 1 from core.stages s where s.workspace_id = p_workspace_id and s.id = p_stage_id and s.is_automatic)
$$;

create or replace function private.requalify_company(p_workspace_id uuid, p_company_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_enrollment core.enrollments;
  v_rule core.qualification_rules;
begin
  for v_enrollment in
    select e.* from core.enrollments e
    where e.workspace_id = p_workspace_id and e.company_id = p_company_id
      and private.rule_managed_stage(p_workspace_id, e.pipeline_id, e.stage_id)
  loop
    v_rule := private.matching_rule(p_workspace_id, v_enrollment);
    if v_rule.id is not null then
      perform private.change_enrollment_stage(p_workspace_id, v_enrollment, private.stage_key(v_rule.stage_id), v_rule.outcome_reason);
    end if;
  end loop;
end;
$$;

create function private.latest_crawl_attempt(p_workspace_id uuid, p_company_id uuid)
returns core.crawl_runs
language sql
stable
set search_path = ''
as $$
  select r.* from core.crawl_runs r
  join core.presences p on p.workspace_id = r.workspace_id and p.id = r.presence_id
  where r.workspace_id = p_workspace_id and p.company_id = p_company_id
  order by r.created_at desc, r.finished_at desc, r.id
  limit 1
$$;

create function private.computed_field_keys()
returns text[]
language sql
immutable
set search_path = ''
as $$ select array['crawl_status'] $$;

create or replace function private.company_data(p_workspace_id uuid, p_company_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select c.attributes || jsonb_strip_nulls(jsonb_build_object(
    'name', c.name, 'legal_name', c.legal_name, 'country', c.country, 'tax_no', c.tax_no,
    'reg_no', c.reg_no, 'phone', c.phone, 'address', c.address, 'source', c.source,
    'crawl_status', (private.latest_crawl_attempt(p_workspace_id, p_company_id)).status
  ))
  from core.companies c
  where c.workspace_id = p_workspace_id and c.id = p_company_id
$$;

create or replace function private.require_field_key_available()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if private.is_core_field(new.entity, new.key) or new.key::text = any (private.computed_field_keys()) then
    perform private.invalid('field_key_reserved', new.key);
  end if;
  perform pg_advisory_xact_lock(hashtextextended(new.workspace_id::text || new.entity || new.key, 0));
  if exists (
    select 1 from core.field_definitions f
    where f.workspace_id = new.workspace_id
      and f.entity = new.entity
      and f.key = new.key
      and f.id <> new.id
      and private.field_scope_matches(new.entity, f.campaign_id, new.campaign_id)
  ) then
    perform private.invalid('field_key_taken', new.key);
  end if;
  return new;
end;
$$;

create or replace function private.apply_crawl_run(p_job core.jobs, p_run core.crawl_runs, p_facts jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_job.company_id is not null and p_run.status = 'done' then
    perform private.write_fields(
      p_job.workspace_id, 'company', p_job.company_id,
      private.signal_values(p_job.workspace_id, p_run.signals) || coalesce(p_facts, '{}'), 'crawl', null, null, p_run.id
    );
  end if;
  perform private.record_activity(
    p_job.workspace_id, 'crawl.finished', private.job_subject(p_job),
    jsonb_build_object('crawl_run_id', p_run.id, 'company_id', p_job.company_id, 'presence_id', p_run.presence_id, 'status', p_run.status)
  );
  if p_job.company_id is null then
    return;
  end if;
  if p_run.status = 'done' then
    perform private.after_company_data(p_job.workspace_id, p_job.company_id);
  else
    perform private.requalify_company(p_job.workspace_id, p_job.company_id);
  end if;
end;
$$;

create or replace view api_v1.company_detail with (security_invoker = on) as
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
    from private.latest_crawl_attempt(c.workspace_id, c.id) r
    where r.id is not null
  ) as latest_crawl
from core.companies c
where c.merged_into_id is null;

create or replace view api_v1.campaign_board with (security_invoker = on) as
select
  e.id, e.campaign_id, e.company_id, co.name as company_name,
  private.primary_domain(e.workspace_id, e.company_id) as domain,
  coalesce(e.contact_id, co.primary_contact_id) as contact_id, ct.full_name as contact_name, ct.email as contact_email,
  e.stage_id, s.key::text as stage_key, s.label as stage_label, s.position as stage_position, s.kind as stage_kind,
  e.outcome_reason, e.current_step_id, e.next_action_at, e.owner_id, e.source, e.attributes,
  co.attributes as company_attributes, e.created_at, e.updated_at,
  s.is_automatic as stage_is_automatic,
  lc.status as crawl_status, lc.error as crawl_error, lc.finished_at as crawl_finished_at,
  coalesce((
    select jsonb_object_agg(j.kind, jsonb_build_object('status', j.status, 'last_error', j.last_error, 'updated_at', j.updated_at))
    from (
      select distinct on (x.kind) x.kind, x.status, x.last_error, x.updated_at
      from core.jobs x
      where x.workspace_id = e.workspace_id and x.company_id = e.company_id and x.kind not in ('enrich', 'registry')
      order by x.kind, x.created_at desc, x.id
    ) j
  ), '{}') as latest_jobs,
  coalesce((
    select jsonb_object_agg(j.enricher_id, jsonb_build_object(
      'name', n.name, 'kind', n.kind, 'status', j.status, 'last_error', j.last_error, 'updated_at', j.updated_at
    ))
    from (
      select distinct on (x.enricher_id) x.enricher_id, x.status, x.last_error, x.updated_at
      from core.jobs x
      where x.workspace_id = e.workspace_id and x.company_id = e.company_id and x.enricher_id is not null
      order by x.enricher_id, x.created_at desc, x.id
    ) j
    join core.enrichers n on n.workspace_id = e.workspace_id and n.id = j.enricher_id
  ), '{}') as latest_enrichments
from core.enrollments e
join core.stages s on s.workspace_id = e.workspace_id and s.id = e.stage_id
left join core.companies co on co.workspace_id = e.workspace_id and co.id = e.company_id
left join core.contacts ct on ct.workspace_id = e.workspace_id and ct.id = coalesce(e.contact_id, co.primary_contact_id)
left join lateral private.latest_crawl_attempt(e.workspace_id, e.company_id) lc on true;

grant execute on function private.latest_crawl_attempt(uuid, uuid) to authenticated;
