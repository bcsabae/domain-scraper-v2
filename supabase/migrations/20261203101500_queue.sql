create function private.default_lease_seconds()
returns integer
language sql
immutable
set search_path = ''
as $$ select 300 $$;

create function private.registry_max_age()
returns interval
language sql
immutable
set search_path = ''
as $$ select interval '30 days' $$;

create function private.retry_delay(p_attempts integer)
returns interval
language sql
immutable
set search_path = ''
as $$ select least(make_interval(mins => power(2, greatest(p_attempts - 1, 0))::integer), interval '1 hour') $$;

create function private.job_subject(p_job core.jobs)
returns jsonb
language sql
immutable
set search_path = ''
as $$ select jsonb_strip_nulls(jsonb_build_object('company_id', p_job.company_id)) $$;

create function private.enriched_since_crawl(p_workspace_id uuid, p_enricher_id uuid, p_company_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from core.jobs j
    where j.workspace_id = p_workspace_id and j.enricher_id = p_enricher_id and j.company_id = p_company_id
      and j.status in ('queued', 'running', 'done')
      and j.created_at >= coalesce((
        select max(r.finished_at) from core.crawl_runs r
        join core.presences p on p.workspace_id = r.workspace_id and p.id = r.presence_id
        where p.workspace_id = p_workspace_id and p.company_id = p_company_id
      ), '-infinity')
  )
$$;

create function private.queue_triggered_enrichers(p_workspace_id uuid, p_company_id uuid, p_trigger text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_enricher_id uuid;
begin
  for v_enricher_id in
    select e.id from core.enrichers e
    where e.workspace_id = p_workspace_id and e."trigger" = p_trigger and e.enabled
      and not private.enriched_since_crawl(p_workspace_id, e.id, p_company_id)
    order by e.created_at
  loop
    perform private.run_enricher(p_workspace_id, v_enricher_id, array[p_company_id]);
  end loop;
end;
$$;

create function private.requalify_company(p_workspace_id uuid, p_company_id uuid)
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
      and e.stage_id = private.first_stage(p_workspace_id, e.pipeline_id)
  loop
    v_rule := private.matching_rule(p_workspace_id, v_enrollment);
    if v_rule.id is not null then
      perform private.change_enrollment_stage(p_workspace_id, v_enrollment, private.stage_key(v_rule.stage_id), v_rule.outcome_reason);
    end if;
  end loop;
end;
$$;

create function private.after_company_data(p_workspace_id uuid, p_company_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform private.queue_triggered_enrichers(p_workspace_id, p_company_id, 'after_crawl');
  perform private.requalify_company(p_workspace_id, p_company_id);
end;
$$;

create function private.merged_profile_config(p_workspace_id uuid, p_profile_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'default', coalesce((select config from core.scrape_profiles where workspace_id = p_workspace_id and is_default), '{}'),
    'profile', coalesce((select config from core.scrape_profiles where workspace_id = p_workspace_id and id = p_profile_id), '{}'),
    'secret_refs', coalesce((select secret_refs from core.scrape_profiles where workspace_id = p_workspace_id and id = p_profile_id), '{}')
  )
$$;

create function private.signal_definitions(p_workspace_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'name', s.name, 'field_key', f.key, 'kind', s.kind, 'value', s.value, 'target', s.target, 'fails_run', s.fails_run
  ) order by s.name), '[]')
  from core.signals s
  join core.field_definitions f on f.workspace_id = s.workspace_id and f.id = s.field_definition_id
  where s.workspace_id = p_workspace_id and s.enabled
$$;

create function private.signal_values(p_workspace_id uuid, p_results jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(d ->> 'field_key', p_results -> (d ->> 'name')), '{}')
  from jsonb_array_elements(private.signal_definitions(p_workspace_id)) d
  where jsonb_typeof(p_results -> (d ->> 'name')) = 'boolean'
$$;

create function private.signal_field_key(p_workspace_id uuid, p_signal_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select d ->> 'field_key' from jsonb_array_elements(private.signal_definitions(p_workspace_id)) d where d ->> 'id' = p_signal_id::text
$$;

create function private.mail_account_context(p_workspace_id uuid, p_mail_account_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('id', a.id, 'provider', a.provider, 'login_email', a.login_email, 'secret_ref', a.secret_ref, 'sync_cursor', a.sync_cursor)
  from core.mail_accounts a where a.workspace_id = p_workspace_id and a.id = p_mail_account_id
$$;

create function private.cached_registry(p_workspace_id uuid, p_company_id uuid, p_provider text, p_max_age interval)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select r.data from core.registry_cache r
  join core.companies c on c.workspace_id = p_workspace_id and c.id = p_company_id
  where r.country = c.country and r.provider = p_provider
    and ((r.id_kind = 'reg' and r.id_value = c.reg_no) or (r.id_kind = 'tax' and r.id_value = c.tax_no))
    and r.fetched_at > now() - coalesce(p_max_age, private.registry_max_age())
  order by r.id_kind = 'reg' desc, r.fetched_at desc
  limit 1
$$;

create function private.crawl_job_context(p_job core.jobs)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'presence', (select jsonb_build_object('id', p.id, 'identifier', p.identifier_norm, 'url', p.url) from core.presences p where p.id = p_job.presence_id),
    'config', private.merged_profile_config(p_job.workspace_id, p_job.scrape_profile_id),
    'signals', private.signal_definitions(p_job.workspace_id),
    'saved_run', (select jsonb_build_object('id', r.id, 'status', r.status, 'stats', r.stats) from core.crawl_runs r
                  where r.workspace_id = p_job.workspace_id and r.job_id = p_job.id)
  )
$$;

create function private.backfill_job_context(p_job core.jobs)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'signal', (select d from jsonb_array_elements(private.signal_definitions(p_job.workspace_id)) d where d ->> 'id' = p_job.payload ->> 'signal_id'),
    'crawl_run', (select jsonb_build_object('id', r.id, 'raw_path', r.raw_path) from core.crawl_runs r
                  where r.workspace_id = p_job.workspace_id and r.id = (p_job.payload ->> 'crawl_run_id')::uuid)
  )
$$;

create function private.latest_crawl_run(p_workspace_id uuid, p_company_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('id', r.id, 'raw_path', r.raw_path, 'extracts', r.extracts, 'finished_at', r.finished_at)
  from core.crawl_runs r
  join core.presences p on p.workspace_id = r.workspace_id and p.id = r.presence_id
  where r.workspace_id = p_workspace_id and p.company_id = p_company_id and r.status = 'done'
  order by r.finished_at desc
  limit 1
$$;

create function private.enrich_job_context(p_job core.jobs)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'enricher', jsonb_build_object('id', e.id, 'kind', e.kind, 'config', e.config, 'writes', e.writes),
    'company', private.company_data(p_job.workspace_id, p_job.company_id),
    'crawl_run', case when p_job.kind = 'enrich' then private.latest_crawl_run(p_job.workspace_id, p_job.company_id) end,
    'registry_cache', case when p_job.kind = 'registry' then private.cached_registry(p_job.workspace_id, p_job.company_id, e.config ->> 'provider', e.refresh_after) end
  )
  from core.enrichers e where e.workspace_id = p_job.workspace_id and e.id = p_job.enricher_id
$$;

create function private.send_job_context(p_job core.jobs)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'message', jsonb_build_object(
      'id', m.id, 'to_email', m.to_email, 'subject', m.subject, 'body', m.body,
      'provider_draft_id', m.provider_draft_id, 'thread_id', m.thread_id, 'in_reply_to', m.in_reply_to
    ),
    'sender', jsonb_build_object('id', s.id, 'email', s.email, 'display_name', s.display_name, 'signature_html', s.signature_html),
    'mail_account', private.mail_account_context(p_job.workspace_id, s.mail_account_id)
  )
  from core.messages m
  join core.sender_identities s on s.workspace_id = m.workspace_id and s.id = m.sender_identity_id
  where m.workspace_id = p_job.workspace_id and m.id = (p_job.payload ->> 'message_id')::uuid
$$;

create function private.sync_job_context(p_job core.jobs)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'mail_account', private.mail_account_context(p_job.workspace_id, (p_job.payload ->> 'mail_account_id')::uuid),
    'sender_identities', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'email', s.email)), '[]')
                          from core.sender_identities s
                          where s.workspace_id = p_job.workspace_id and s.mail_account_id = (p_job.payload ->> 'mail_account_id')::uuid)
  )
$$;

create function private.webhook_job_context(p_job core.jobs)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('webhook', jsonb_build_object('id', w.id, 'url', w.url, 'secret_ref', w.secret_ref, 'options', w.options))
  from core.webhooks w where w.workspace_id = p_job.workspace_id and w.id = (p_job.payload ->> 'webhook_id')::uuid
$$;

create function private.job_context(p_job core.jobs)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(case p_job.kind
    when 'crawl' then private.crawl_job_context(p_job)
    when 'backfill' then private.backfill_job_context(p_job)
    when 'enrich' then private.enrich_job_context(p_job)
    when 'registry' then private.enrich_job_context(p_job)
    when 'send' then private.send_job_context(p_job)
    when 'sync' then private.sync_job_context(p_job)
    when 'webhook' then private.webhook_job_context(p_job)
  end, '{}')
$$;

create function private.on_send_job_failed(p_job core.jobs)
returns void
language sql
set search_path = ''
begin atomic
  update core.messages set status = 'failed', scheduled_at = null
  where workspace_id = p_job.workspace_id and id = (p_job.payload ->> 'message_id')::uuid and status in ('approved', 'scheduled');
end;

create function private.set_job_status(p_job_id uuid, p_status text, p_error text, p_run_after timestamptz default null)
returns core.jobs
language plpgsql
set search_path = ''
as $$
declare
  v_job core.jobs;
begin
  update core.jobs
  set status = p_status,
      last_error = coalesce(p_error, last_error),
      locked_by = null,
      locked_until = null,
      run_after = coalesce(p_run_after, run_after)
  where id = p_job_id
  returning * into v_job;
  if v_job.status = 'dead' then
    perform private.record_activity(
      v_job.workspace_id, 'job.dead', private.job_subject(v_job),
      jsonb_build_object('job_id', v_job.id, 'kind', v_job.kind, 'last_error', v_job.last_error, 'attempts', v_job.attempts)
    );
  end if;
  if v_job.status in ('failed', 'dead') and v_job.kind = 'send' then
    perform private.on_send_job_failed(v_job);
  end if;
  return v_job;
end;
$$;

create function private.retry_or_bury(p_job core.jobs, p_error text, p_backoff boolean default true)
returns text
language plpgsql
set search_path = ''
as $$
begin
  if p_job.attempts >= p_job.max_attempts then
    return (private.set_job_status(p_job.id, 'dead', p_error)).status;
  end if;
  return (private.set_job_status(
    p_job.id, 'queued', p_error, now() + case when p_backoff then private.retry_delay(p_job.attempts) else interval '0' end
  )).status;
end;
$$;

create function private.is_suppressed_send(p_job core.jobs)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_job.kind = 'send' and exists (
    select 1 from core.messages m
    left join core.contacts c on c.workspace_id = m.workspace_id and c.id = m.contact_id
    where m.workspace_id = p_job.workspace_id and m.id = (p_job.payload ->> 'message_id')::uuid
      and private.is_suppressed(m.workspace_id, m.to_email::text, c.phone_e164, m.company_id)
  )
$$;

create function private.lease_bounds(out min_seconds integer, out max_seconds integer)
language sql
immutable
set search_path = ''
as $$ select 30, 3600 $$;

create function private.require_lease(p_seconds integer)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_seconds integer := coalesce(p_seconds, private.default_lease_seconds());
begin
  if v_seconds not between (private.lease_bounds()).min_seconds and (private.lease_bounds()).max_seconds then
    perform private.invalid('invalid_lease', v_seconds::text);
  end if;
  return v_seconds;
end;
$$;

create function api_v1.claim_jobs(p_kinds text[], p_n integer, p_worker text, p_lease_seconds integer default null)
returns table (id uuid, kind text, payload jsonb, attempts integer, max_attempts integer, company_id uuid, locked_until timestamptz, context jsonb)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.worker_workspace();
  v_lease integer := private.require_lease(p_lease_seconds);
  v_job core.jobs;
begin
  if coalesce(btrim(p_worker), '') = '' then
    perform private.invalid('worker_name_required');
  end if;
  if p_n is null or p_n < 1 then
    perform private.invalid('invalid_claim');
  end if;
  for v_job in
    with picked as (
      select j.id from core.jobs j
      where j.workspace_id = v_workspace_id and j.status = 'queued' and j.run_after <= now() and j.kind = any (p_kinds)
      order by j.priority desc, j.run_after, j.created_at
      limit p_n
      for update skip locked
    )
    update core.jobs j
    set status = 'running', locked_by = p_worker, locked_until = now() + make_interval(secs => v_lease), attempts = j.attempts + 1
    from picked
    where j.id = picked.id
    returning j.*
  loop
    if private.is_suppressed_send(v_job) then
      perform private.set_job_status(v_job.id, 'failed', 'recipient_suppressed');
      continue;
    end if;
    id := v_job.id;
    kind := v_job.kind;
    payload := v_job.payload;
    attempts := v_job.attempts;
    max_attempts := v_job.max_attempts;
    company_id := v_job.company_id;
    locked_until := v_job.locked_until;
    context := private.job_context(v_job);
    return next;
  end loop;
end;
$$;

create function private.held_job(p_workspace_id uuid, p_job_id uuid, p_worker text, p_kinds text[] default null)
returns core.jobs
language plpgsql
stable
set search_path = ''
as $$
declare
  v_job core.jobs;
begin
  select * into v_job from core.jobs where workspace_id = p_workspace_id and id = p_job_id;
  if v_job.id is null then
    perform private.not_found('job_not_found');
  end if;
  if v_job.status <> 'running' or (p_kinds is not null and not v_job.kind = any (p_kinds)) then
    perform private.invalid('job_not_running', v_job.status);
  end if;
  if v_job.locked_by is distinct from p_worker or v_job.locked_until <= now() then
    perform private.forbidden('lease_lost');
  end if;
  return v_job;
end;
$$;

create function api_v1.renew_job(p_job_id uuid, p_worker text, p_lease_seconds integer default null)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.worker_workspace();
  v_until timestamptz;
begin
  perform private.held_job(v_workspace_id, p_job_id, p_worker);
  update core.jobs set locked_until = now() + make_interval(secs => private.require_lease(p_lease_seconds))
  where id = p_job_id
  returning locked_until into v_until;
  return v_until;
end;
$$;

create function private.complete_send_job(p_job core.jobs, p_result jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_message_id uuid := (p_job.payload ->> 'message_id')::uuid;
begin
  update core.messages
  set provider_draft_id = coalesce(p_result ->> 'provider_draft_id', provider_draft_id),
      provider_message_id = coalesce(p_result ->> 'provider_message_id', provider_message_id),
      rfc822_message_id = coalesce(p_result ->> 'rfc822_message_id', rfc822_message_id),
      thread_id = coalesce(p_result ->> 'thread_id', thread_id)
  where workspace_id = p_job.workspace_id and id = v_message_id;
  if p_job.payload ->> 'action' = private.send_action('app_send') then
    perform private.record_sent(p_job.workspace_id, v_message_id, coalesce((p_result ->> 'sent_at')::timestamptz, now()));
  end if;
end;
$$;

create function private.require_writable(p_enricher core.enrichers, p_values jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_key text := (select k from jsonb_object_keys(coalesce(p_values, '{}')) k where not k = any (p_enricher.writes) limit 1);
begin
  if v_key is not null then
    perform private.invalid('field_not_writable', v_key);
  end if;
  return coalesce(p_values, '{}');
end;
$$;

create function private.maps_source()
returns text
language sql
immutable
set search_path = ''
as $$ select 'maps search' $$;

create function private.complete_enrich_job(p_job core.jobs, p_result jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_enricher core.enrichers;
  v_item jsonb;
  v_company_id uuid;
begin
  select * into v_enricher from core.enrichers where workspace_id = p_job.workspace_id and id = p_job.enricher_id;
  if v_enricher.kind = 'maps' then
    for v_item in select jsonb_array_elements(coalesce(p_result -> 'companies', '[]')) loop
      v_company_id := private.upsert_company(
        p_job.workspace_id, coalesce(v_item -> 'values', '{}') || jsonb_build_object('source', private.maps_source()),
        coalesce(v_item -> 'presences', '[]'), 'crawl'
      );
      if p_job.payload ->> 'campaign_id' is not null then
        perform private.enroll(p_job.workspace_id, (p_job.payload ->> 'campaign_id')::uuid, array[v_company_id], null, private.maps_source());
      end if;
    end loop;
  elsif p_job.company_id is not null and p_result ? 'values' then
    perform private.write_fields(
      p_job.workspace_id, 'company', p_job.company_id, private.require_writable(v_enricher, p_result -> 'values'), 'ai', null, p_job.enricher_id
    );
    perform private.after_company_data(p_job.workspace_id, p_job.company_id);
  end if;
end;
$$;

create function private.complete_sync_job(p_job core.jobs, p_result jsonb)
returns void
language sql
set search_path = ''
begin atomic
  update core.mail_accounts set sync_cursor = p_result ->> 'cursor'
  where workspace_id = p_job.workspace_id and id = (p_job.payload ->> 'mail_account_id')::uuid
    and jsonb_typeof(p_result -> 'cursor') = 'string';
end;

create function private.complete_backfill_job(p_job core.jobs, p_result jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if jsonb_typeof(p_result -> 'matched') is distinct from 'boolean' then
    perform private.invalid('backfill_result_required');
  end if;
  perform private.write_fields(
    p_job.workspace_id, 'company', p_job.company_id,
    jsonb_build_object(private.signal_field_key(p_job.workspace_id, (p_job.payload ->> 'signal_id')::uuid), p_result -> 'matched'),
    'crawl', null, null, (p_job.payload ->> 'crawl_run_id')::uuid
  );
end;
$$;

create function private.worker_shutdown_reason()
returns text
language sql
immutable
set search_path = ''
as $$ select 'worker_shutdown' $$;

create function private.release_delay(p_kind text)
returns interval
language sql
immutable
set search_path = ''
as $$ select case when p_kind = 'send' then interval '2 minutes' else interval '0' end $$;

create function api_v1.release_job(p_job_id uuid, p_worker text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.worker_workspace();
begin
  perform private.held_job(v_workspace_id, p_job_id, p_worker);
  update core.jobs
  set attempts = greatest(attempts - 1, 0), run_after = now() + private.release_delay(kind)
  where id = p_job_id;
  return (private.set_job_status(p_job_id, 'queued', private.worker_shutdown_reason())).status;
end;
$$;

create function api_v1.complete_job(p_job_id uuid, p_worker text, p_result jsonb default '{}')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.worker_workspace();
  v_job core.jobs := private.held_job(v_workspace_id, p_job_id, p_worker);
  v_result jsonb := coalesce(p_result, '{}');
begin
  case v_job.kind
    when 'send' then perform private.complete_send_job(v_job, v_result);
    when 'enrich' then perform private.complete_enrich_job(v_job, v_result);
    when 'backfill' then perform private.complete_backfill_job(v_job, v_result);
    when 'sync' then perform private.complete_sync_job(v_job, v_result);
    else null;
  end case;
  update core.jobs set result = v_result where id = p_job_id;
  perform private.set_job_status(p_job_id, 'done', null);
end;
$$;

create function api_v1.fail_job(p_job_id uuid, p_worker text, p_error text, p_retry boolean default true)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.worker_workspace();
  v_job core.jobs := private.held_job(v_workspace_id, p_job_id, p_worker);
begin
  if coalesce(btrim(p_error), '') = '' then
    perform private.invalid('error_required');
  end if;
  if not coalesce(p_retry, true) then
    return (private.set_job_status(p_job_id, 'failed', p_error)).status;
  end if;
  return private.retry_or_bury(v_job, p_error);
end;
$$;

create function private.is_crawl_screenshot(p_job core.jobs, p_item jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    jsonb_typeof(p_item) = 'object'
      and jsonb_typeof(p_item -> 'url') = 'string'
      and p_item ->> 'path' = private.crawl_object_name(p_job.workspace_id, p_job.id, private.crawl_screenshot_file(p_item ->> 'kind'))
      and jsonb_typeof(p_item -> 'w') = 'number'
      and jsonb_typeof(p_item -> 'h') = 'number'
      and pg_catalog.pg_input_is_valid(p_item ->> 'w', 'integer')
      and pg_catalog.pg_input_is_valid(p_item ->> 'h', 'integer'),
    false)
$$;

create function private.require_crawl_values(p_job core.jobs, p_values jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
begin
  perform private.require_object(p_values);
  if not coalesce(p_values ->> 'status' in ('done', 'empty', 'failed'), false) then
    perform private.invalid('invalid_crawl_status', p_values ->> 'status');
  end if;
  if p_values ->> 'status' = 'failed' and coalesce(btrim(p_values ->> 'error'), '') = '' then
    perform private.invalid('crawl_error_required');
  end if;
  if p_values ->> 'raw_path' is not null
     and p_values ->> 'raw_path' is distinct from private.crawl_object_name(p_job.workspace_id, p_job.id, private.crawl_raw_file()) then
    perform private.invalid('invalid_raw_path', p_values ->> 'raw_path');
  end if;
  if p_values ? 'screenshots' and (
    jsonb_typeof(p_values -> 'screenshots') <> 'array'
    or exists (select 1 from jsonb_array_elements(p_values -> 'screenshots') i where not private.is_crawl_screenshot(p_job, i))
  ) then
    perform private.invalid('invalid_screenshots');
  end if;
  return p_values;
end;
$$;

create function private.insert_crawl_run(p_job core.jobs, p_values jsonb)
returns core.crawl_runs
language sql
set search_path = ''
as $$
  insert into core.crawl_runs (
    workspace_id, presence_id, job_id, scrape_profile_id, config, status, error, signals, extracts, stats,
    raw_path, raw_bytes, screenshots, started_at, finished_at
  )
  values (
    p_job.workspace_id, p_job.presence_id, p_job.id, p_job.scrape_profile_id,
    coalesce(p_values -> 'config', '{}'), p_values ->> 'status', p_values ->> 'error',
    coalesce(p_values -> 'signals', '{}'), coalesce(p_values -> 'extracts', '{}'), coalesce(p_values -> 'stats', '{}'),
    p_values ->> 'raw_path', (p_values ->> 'raw_bytes')::integer, coalesce(p_values -> 'screenshots', '[]'),
    (p_values ->> 'started_at')::timestamptz, coalesce((p_values ->> 'finished_at')::timestamptz, now())
  )
  returning *
$$;

create function private.apply_crawl_run(p_job core.jobs, p_run core.crawl_runs, p_facts jsonb)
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
  if p_job.company_id is not null and p_run.status = 'done' then
    perform private.after_company_data(p_job.workspace_id, p_job.company_id);
  end if;
end;
$$;

create function api_v1.save_crawl_run(p_job_id uuid, p_worker text, p_values jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.worker_workspace();
  v_job core.jobs := private.held_job(v_workspace_id, p_job_id, p_worker, array['crawl']);
  v_values jsonb := private.require_crawl_values(v_job, p_values);
  v_run core.crawl_runs;
begin
  select * into v_run from core.crawl_runs where workspace_id = v_workspace_id and job_id = p_job_id;
  if v_run.id is not null then
    return v_run.id;
  end if;
  v_run := private.insert_crawl_run(v_job, v_values);
  perform private.apply_crawl_run(v_job, v_run, v_values -> 'facts');
  return v_run.id;
end;
$$;

create function private.cache_registry_record(p_job core.jobs, p_enricher core.enrichers, p_country text, p_record jsonb, p_keys jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_company core.companies;
  v_key record;
begin
  select * into v_company from core.companies where workspace_id = p_job.workspace_id and id = p_job.company_id;
  for v_key in
    select k.kind, k.value, case k.kind when 'tax' then v_company.tax_no when 'reg' then v_company.reg_no end as own
    from (values ('tax', p_keys ->> 'tax'), ('reg', p_keys ->> 'reg')) k(kind, value)
    where coalesce(btrim(k.value), '') <> ''
  loop
    if v_key.value is distinct from v_key.own or p_country is distinct from v_company.country then
      perform private.invalid('invalid_cache_key', v_key.kind);
    end if;
    insert into core.registry_cache (country, provider, id_kind, id_value, data, fetched_at)
    values (p_country, p_enricher.config ->> 'provider', v_key.kind, v_key.value, p_record, now())
    on conflict (country, provider, id_kind, id_value) do update set data = excluded.data, fetched_at = excluded.fetched_at;
  end loop;
end;
$$;

create function api_v1.save_registry_result(p_job_id uuid, p_worker text, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.worker_workspace();
  v_job core.jobs := private.held_job(v_workspace_id, p_job_id, p_worker, array['registry']);
  v_data jsonb := private.require_object(p_data);
  v_country text := private.require_country(v_data ->> 'country');
  v_enricher core.enrichers;
begin
  if v_country is null or jsonb_typeof(v_data -> 'values') is distinct from 'object' or v_data -> 'values' = '{}'::jsonb then
    perform private.invalid('registry_result_empty');
  end if;
  select * into v_enricher from core.enrichers where workspace_id = v_workspace_id and id = v_job.enricher_id;
  if v_data ? 'record' then
    perform private.cache_registry_record(v_job, v_enricher, v_country, private.require_object(v_data -> 'record'), v_data -> 'cache_keys');
  end if;
  perform private.write_fields(
    v_workspace_id, 'company', v_job.company_id, private.require_writable(v_enricher, v_data -> 'values'),
    'registry', v_data ->> 'source_url', v_job.enricher_id
  );
  perform private.after_company_data(v_workspace_id, v_job.company_id);
end;
$$;

create function private.match_enrollment(p_workspace_id uuid, p_sender_identity_id uuid, p_message jsonb)
returns core.enrollments
language sql
stable
set search_path = ''
as $$
  select e.* from core.enrollments e
  where e.workspace_id = p_workspace_id
    and e.id = coalesce(
      (select m.enrollment_id from core.messages m
       where m.workspace_id = p_workspace_id and m.direction = 'out' and m.enrollment_id is not null
         and ((p_message ->> 'thread_id' is not null and m.thread_id = p_message ->> 'thread_id')
              or (p_message ->> 'in_reply_to' is not null and m.rfc822_message_id = p_message ->> 'in_reply_to'))
       order by m.created_at desc limit 1),
      (select m.enrollment_id from core.messages m
       where m.workspace_id = p_workspace_id and m.direction = 'out' and m.enrollment_id is not null
         and m.sender_identity_id = p_sender_identity_id
         and lower(m.to_email::text) = lower(p_message ->> 'from_email')
       order by m.created_at desc limit 1)
    )
$$;

create function private.stop_sequence(p_workspace_id uuid, p_enrollment_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_message_id uuid;
begin
  update core.enrollments set next_action_at = null where workspace_id = p_workspace_id and id = p_enrollment_id;
  for v_message_id in
    select id from core.messages
    where workspace_id = p_workspace_id and enrollment_id = p_enrollment_id and direction = 'out'
      and status = any (private.pending_outgoing_statuses())
  loop
    perform private.cancel_send_jobs(p_workspace_id, v_message_id);
    update core.messages set status = 'cancelled', scheduled_at = null where id = v_message_id;
  end loop;
end;
$$;

create function private.is_our_thread(p_workspace_id uuid, p_sender_identity_id uuid, p_thread_id text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_thread_id is not null and exists (
    select 1 from core.messages m
    where m.workspace_id = p_workspace_id and m.sender_identity_id = p_sender_identity_id and m.thread_id = p_thread_id
  )
$$;

create function private.record_reply(p_workspace_id uuid, p_sender_identity_id uuid, p_item jsonb)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_enrollment core.enrollments := private.match_enrollment(p_workspace_id, p_sender_identity_id, p_item);
  v_contact_id uuid := coalesce(v_enrollment.contact_id, (private.contact_by_email(p_workspace_id, p_item ->> 'from_email')).id);
  v_message core.messages;
begin
  if v_enrollment.id is null and v_contact_id is null and not private.is_our_thread(p_workspace_id, p_sender_identity_id, p_item ->> 'thread_id') then
    return false;
  end if;
  insert into core.messages (
    workspace_id, enrollment_id, contact_id, company_id, sender_identity_id, direction, status, to_email, subject, body,
    provider_message_id, rfc822_message_id, in_reply_to, thread_id, sent_at
  )
  values (
    p_workspace_id, v_enrollment.id, v_contact_id, v_enrollment.company_id, p_sender_identity_id, 'in', 'received',
    p_item ->> 'to_email', p_item ->> 'subject', p_item ->> 'body', p_item ->> 'provider_message_id',
    p_item ->> 'rfc822_message_id', p_item ->> 'in_reply_to', p_item ->> 'thread_id', (p_item ->> 'received_at')::timestamptz
  )
  on conflict (workspace_id, sender_identity_id, provider_message_id) where provider_message_id is not null do nothing
  returning * into v_message;
  if v_message.id is null then
    return false;
  end if;
  perform private.record_activity(
    p_workspace_id, 'message.received', private.message_subject(v_message),
    jsonb_build_object('message_id', v_message.id, 'enrollment_id', v_enrollment.id, 'sender_identity_id', p_sender_identity_id, 'thread_id', v_message.thread_id)
  );
  if v_enrollment.id is not null then
    perform private.stop_sequence(p_workspace_id, v_enrollment.id);
    perform private.apply_campaign_stage(p_workspace_id, v_enrollment.id, 'stage_on_reply');
  end if;
  return true;
end;
$$;

create function private.record_outgoing_sync(p_workspace_id uuid, p_sender_identity_id uuid, p_item jsonb)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_message core.messages;
begin
  select m.* into v_message from core.messages m
  where m.workspace_id = p_workspace_id and m.sender_identity_id = p_sender_identity_id and m.direction = 'out'
    and m.status in ('approved', 'scheduled', 'draft')
    and (
      (p_item ->> 'provider_draft_id' is not null and m.provider_draft_id = p_item ->> 'provider_draft_id')
      or (p_item ->> 'rfc822_message_id' is not null and m.rfc822_message_id = p_item ->> 'rfc822_message_id')
      or (
        m.provider_draft_id is not null and m.status in ('approved', 'scheduled')
        and p_item ->> 'thread_id' is not null and m.thread_id = p_item ->> 'thread_id'
        and lower(m.to_email) = lower(p_item ->> 'to_email')
      )
    )
    and not exists (
      select 1 from core.messages other
      where other.workspace_id = p_workspace_id and other.sender_identity_id = p_sender_identity_id
        and other.provider_message_id = p_item ->> 'provider_message_id'
    )
  order by
    (m.provider_draft_id = p_item ->> 'provider_draft_id') desc nulls last,
    (m.rfc822_message_id = p_item ->> 'rfc822_message_id') desc nulls last,
    m.created_at
  limit 1;
  if v_message.id is null then
    return false;
  end if;
  update core.messages
  set provider_message_id = p_item ->> 'provider_message_id',
      rfc822_message_id = coalesce(p_item ->> 'rfc822_message_id', rfc822_message_id),
      thread_id = coalesce(p_item ->> 'thread_id', thread_id)
  where id = v_message.id;
  perform private.cancel_send_jobs(p_workspace_id, v_message.id);
  perform private.record_sent(p_workspace_id, v_message.id, coalesce((p_item ->> 'sent_at')::timestamptz, now()));
  return true;
end;
$$;

create function private.sync_item_relevant(p_workspace_id uuid, p_mail_account_id uuid, p_item jsonb)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from core.sender_identities s
    where s.workspace_id = p_workspace_id and s.mail_account_id = p_mail_account_id
      and (
        private.is_our_thread(p_workspace_id, s.id, p_item ->> 'thread_id')
        or (private.contact_by_email(p_workspace_id, p_item ->> 'from_email')).id is not null
        or exists (
          select 1 from jsonb_array_elements_text(coalesce(p_item -> 'to_emails', '[]')) t(email)
          where (private.contact_by_email(p_workspace_id, t.email)).id is not null
        )
      )
  )
$$;

create function api_v1.sync_relevance(p_job_id uuid, p_worker text, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.worker_workspace();
  v_job core.jobs := private.held_job(v_workspace_id, p_job_id, p_worker, array['sync']);
begin
  return jsonb_build_object('relevant', coalesce((
    select jsonb_agg(i -> 'key')
    from jsonb_array_elements(private.require_array(p_items)) i
    where private.sync_item_relevant(v_workspace_id, (v_job.payload ->> 'mail_account_id')::uuid, i)
  ), '[]'));
end;
$$;

create function api_v1.save_messages(p_job_id uuid, p_worker text, p_sender_identity_id uuid, p_messages jsonb, p_cursor text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.worker_workspace();
  v_job core.jobs := private.held_job(v_workspace_id, p_job_id, p_worker, array['sync']);
  v_item jsonb;
  v_count integer := 0;
begin
  if not exists (
    select 1 from core.sender_identities s
    where s.workspace_id = v_workspace_id and s.id = p_sender_identity_id and s.mail_account_id = (v_job.payload ->> 'mail_account_id')::uuid
  ) then
    perform private.not_found('sender_identity_not_found');
  end if;
  for v_item in select jsonb_array_elements(private.require_array(p_messages)) loop
    if coalesce(v_item ->> 'provider_message_id', '') = '' then
      perform private.invalid('provider_message_id_required');
    end if;
    if coalesce(v_item ->> 'direction', 'in') = 'out' then
      v_count := v_count + private.record_outgoing_sync(v_workspace_id, p_sender_identity_id, v_item)::integer;
    else
      v_count := v_count + private.record_reply(v_workspace_id, p_sender_identity_id, v_item)::integer;
    end if;
  end loop;
  return v_count;
end;
$$;

create function private.step_blockers()
returns text[]
language sql
immutable
set search_path = ''
as $$ select array['empty_placeholder', 'no_recipient', 'recipient_suppressed', 'no_active_template'] $$;

create function private.create_step_task(p_enrollment core.enrollments, p_step core.sequence_steps, p_kind text, p_notes text)
returns void
language sql
set search_path = ''
begin atomic
  insert into core.tasks (workspace_id, enrollment_id, step_id, kind, due_at, owner_id, notes)
  values (p_enrollment.workspace_id, p_enrollment.id, p_step.id, p_kind, now(), p_enrollment.owner_id, p_notes);
end;

create function private.act_on_step(p_enrollment core.enrollments, p_step core.sequence_steps)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_campaign core.campaigns;
  v_message_id uuid;
begin
  if p_step.channel = 'call' then
    perform private.create_step_task(p_enrollment, p_step, 'call', null);
    update core.enrollments set current_step_id = p_step.id where id = p_enrollment.id;
    return;
  end if;
  select * into v_campaign from core.campaigns where id = p_enrollment.campaign_id;
  begin
    v_message_id := private.draft_message(p_enrollment.workspace_id, p_enrollment.id, p_step.id);
  exception
    when invalid_parameter_value then
      if not sqlerrm = any (private.step_blockers()) then
        raise;
      end if;
      perform private.create_step_task(p_enrollment, p_step, 'todo', sqlerrm);
      return;
  end;
  if v_campaign.default_send_mode = 'scheduled' then
    perform private.deliver_by_campaign(p_enrollment.workspace_id, v_message_id, v_campaign);
  end if;
end;
$$;

create function private.schedule_due_steps()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_enrollment core.enrollments;
  v_step core.sequence_steps;
  v_count integer := 0;
begin
  for v_enrollment in
    select e.* from core.enrollments e
    join core.campaigns c on c.workspace_id = e.workspace_id and c.id = e.campaign_id
    where e.next_action_at <= now() and c.status = 'active' and c.archived_at is null
    order by e.next_action_at
    for update of e skip locked
  loop
    update core.enrollments set next_action_at = null where id = v_enrollment.id;
    continue when not private.sequence_active(v_enrollment.workspace_id, v_enrollment);
    v_step := private.next_step(v_enrollment.workspace_id, v_enrollment);
    continue when v_step.id is null;
    begin
      perform private.act_on_step(v_enrollment, v_step);
    exception
      when others then
        perform private.create_step_task(v_enrollment, v_step, 'todo', sqlerrm);
    end;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

create function private.reclaim_expired_jobs()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_job core.jobs;
  v_count integer := 0;
begin
  for v_job in
    select * from core.jobs where status = 'running' and locked_until < now() for update skip locked
  loop
    begin
      perform private.retry_or_bury(v_job, 'lease_expired', p_backoff => false);
      v_count := v_count + 1;
    exception
      when others then
        raise warning 'reclaim_failed job=% error=%', v_job.id, sqlerrm;
    end;
  end loop;
  return v_count;
end;
$$;

create function private.recrawl_after(p_settings jsonb)
returns interval
language sql
immutable
set search_path = ''
as $$
  select case when p_settings ->> 'recrawl_after_days' ~ '^[1-9][0-9]{0,3}$'
    then make_interval(days => (p_settings ->> 'recrawl_after_days')::integer) end
$$;

create function private.queue_due_recrawls()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_presence core.presences;
  v_count integer := 0;
begin
  for v_presence in
    select p.* from core.presences p
    join core.workspaces w on w.id = p.workspace_id
    join core.companies c on c.workspace_id = p.workspace_id and c.id = p.company_id
    where p.kind = 'domain' and c.merged_into_id is null and c.archived_at is null
      and private.recrawl_after(w.settings) is not null
      and coalesce(
        (select max(r.finished_at) from core.crawl_runs r where r.workspace_id = p.workspace_id and r.presence_id = p.id),
        '-infinity'
      ) < now() - private.recrawl_after(w.settings)
  loop
    begin
      if private.enqueue_crawl(v_presence.workspace_id, v_presence, private.default_scrape_profile(v_presence.workspace_id)) is not null then
        v_count := v_count + 1;
      end if;
    exception
      when others then
        raise warning 'recrawl_failed presence=% error=%', v_presence.id, sqlerrm;
    end;
  end loop;
  return v_count;
end;
$$;

create function private.queue_gmail_sync()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_account core.mail_accounts;
  v_count integer := 0;
begin
  for v_account in select * from core.mail_accounts where secret_ref is not null loop
    if private.enqueue_job(
      v_account.workspace_id, 'sync', private.job_key('sync', v_account.id::text),
      p_payload => jsonb_build_object('mail_account_id', v_account.id)
    ) is not null then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;
