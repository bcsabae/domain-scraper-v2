create function private.retry_delay(p_attempts integer)
returns interval
language sql
immutable
set search_path = ''
as $$ select least(make_interval(mins => power(2, greatest(p_attempts - 1, 0))::integer), interval '1 hour') $$;

create function private.queue_triggered_enrichers(p_workspace_id uuid, p_company_id uuid, p_trigger text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_enricher_id uuid;
begin
  for v_enricher_id in
    select id from core.enrichers where workspace_id = p_workspace_id and "trigger" = p_trigger and enabled order by created_at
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
    select r.* into v_rule from core.qualification_rules r
    where r.workspace_id = p_workspace_id and r.campaign_id = v_enrollment.campaign_id
      and private.matches_condition(r.condition, private.enrollment_data(p_workspace_id, v_enrollment))
    order by r.position limit 1;
    if v_rule.id is not null then
      perform private.change_enrollment_stage(p_workspace_id, v_enrollment, private.stage_key(v_rule.stage_id), v_rule.outcome_reason);
    end if;
  end loop;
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

create function private.mail_account_context(p_workspace_id uuid, p_mail_account_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('id', a.id, 'provider', a.provider, 'login_email', a.login_email, 'secret_ref', a.secret_ref, 'sync_cursor', a.sync_cursor)
  from core.mail_accounts a where a.workspace_id = p_workspace_id and a.id = p_mail_account_id
$$;

create function private.job_context(p_job core.jobs)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_enricher core.enrichers;
  v_message core.messages;
  v_sender core.sender_identities;
begin
  case p_job.kind
    when 'crawl' then
      return jsonb_build_object(
        'presence', (select jsonb_build_object('id', p.id, 'identifier', p.identifier_norm, 'url', p.url) from core.presences p where p.id = p_job.presence_id),
        'config', private.merged_profile_config(p_job.workspace_id, p_job.scrape_profile_id),
        'signals', private.signal_definitions(p_job.workspace_id)
      );
    when 'backfill' then
      return jsonb_build_object(
        'signal', (select d from jsonb_array_elements(private.signal_definitions(p_job.workspace_id)) d where d ->> 'id' = p_job.payload ->> 'signal_id'),
        'crawl_run', (select jsonb_build_object('id', r.id, 'raw_path', r.raw_path) from core.crawl_runs r
                      where r.workspace_id = p_job.workspace_id and r.id = (p_job.payload ->> 'crawl_run_id')::uuid)
      );
    when 'enrich', 'registry' then
      select * into v_enricher from core.enrichers where workspace_id = p_job.workspace_id and id = p_job.enricher_id;
      return jsonb_build_object(
        'enricher', jsonb_build_object('id', v_enricher.id, 'kind', v_enricher.kind, 'config', v_enricher.config, 'writes', v_enricher.writes),
        'company', private.company_data(p_job.workspace_id, p_job.company_id),
        'registry_cache', case when p_job.kind = 'registry' then private.cached_registry(p_job.workspace_id, p_job.company_id, v_enricher.refresh_after) end
      );
    when 'send' then
      select * into v_message from core.messages where workspace_id = p_job.workspace_id and id = (p_job.payload ->> 'message_id')::uuid;
      select * into v_sender from core.sender_identities where workspace_id = p_job.workspace_id and id = v_message.sender_identity_id;
      return jsonb_build_object(
        'message', jsonb_build_object(
          'id', v_message.id, 'to_email', v_message.to_email, 'subject', v_message.subject, 'body', v_message.body,
          'provider_draft_id', v_message.provider_draft_id, 'thread_id', v_message.thread_id, 'in_reply_to', v_message.in_reply_to
        ),
        'sender', jsonb_build_object('id', v_sender.id, 'email', v_sender.email, 'display_name', v_sender.display_name, 'signature_html', v_sender.signature_html),
        'mail_account', private.mail_account_context(p_job.workspace_id, v_sender.mail_account_id)
      );
    when 'sync' then
      return jsonb_build_object(
        'mail_account', private.mail_account_context(p_job.workspace_id, (p_job.payload ->> 'mail_account_id')::uuid),
        'sender_identities', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'email', s.email)), '[]')
                              from core.sender_identities s
                              where s.workspace_id = p_job.workspace_id and s.mail_account_id = (p_job.payload ->> 'mail_account_id')::uuid)
      );
    when 'webhook' then
      return jsonb_build_object(
        'webhook', (select jsonb_build_object('id', w.id, 'url', w.url, 'secret_ref', w.secret_ref, 'options', w.options)
                    from core.webhooks w where w.workspace_id = p_job.workspace_id and w.id = (p_job.payload ->> 'webhook_id')::uuid)
      );
    else
      return '{}';
  end case;
end;
$$;

create function private.cached_registry(p_workspace_id uuid, p_company_id uuid, p_max_age interval)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select r.data from core.registry_cache r
  join core.companies c on c.workspace_id = p_workspace_id and c.id = p_company_id
  where r.country = c.country
    and ((r.id_kind = 'reg' and r.id_value = c.reg_no) or (r.id_kind = 'tax' and r.id_value = c.tax_no))
    and r.fetched_at > now() - coalesce(p_max_age, interval '30 days')
  order by r.id_kind = 'reg' desc, r.fetched_at desc
  limit 1
$$;

create function private.mark_job(p_job_id uuid, p_status text, p_error text, p_run_after timestamptz default null)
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
      v_job.workspace_id, 'job.dead',
      jsonb_strip_nulls(jsonb_build_object('company_id', v_job.company_id)),
      jsonb_build_object('job_id', v_job.id, 'kind', v_job.kind, 'last_error', v_job.last_error, 'attempts', v_job.attempts)
    );
  end if;
  if v_job.kind = 'send' and v_job.status in ('failed', 'dead') then
    update core.messages set status = 'failed', scheduled_at = null
    where workspace_id = v_job.workspace_id and id = (v_job.payload ->> 'message_id')::uuid and status in ('approved', 'scheduled');
  end if;
  return v_job;
end;
$$;

create function private.reject_suppressed_sends(p_workspace_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_job_id uuid;
begin
  for v_job_id in
    select j.id from core.jobs j
    join core.messages m on m.workspace_id = j.workspace_id and m.id = (j.payload ->> 'message_id')::uuid
    left join core.contacts c on c.workspace_id = m.workspace_id and c.id = m.contact_id
    where j.workspace_id = p_workspace_id and j.kind = 'send' and j.status = 'queued' and j.run_after <= now()
      and private.is_suppressed(p_workspace_id, m.to_email::text, c.phone_e164, m.company_id)
  loop
    perform private.mark_job(v_job_id, 'failed', 'recipient_suppressed');
  end loop;
end;
$$;

create function api_v1.claim_jobs(p_kinds text[], p_n integer, p_worker text, p_lease_seconds integer default 300)
returns table (id uuid, kind text, payload jsonb, attempts integer, max_attempts integer, company_id uuid, locked_until timestamptz, context jsonb)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.worker_workspace();
  v_job core.jobs;
begin
  if coalesce(btrim(p_worker), '') = '' then
    perform private.invalid('worker_name_required');
  end if;
  if p_n is null or p_n < 1 or p_lease_seconds is null or p_lease_seconds < 1 then
    perform private.invalid('invalid_claim');
  end if;
  if 'send' = any (p_kinds) then
    perform private.reject_suppressed_sends(v_workspace_id);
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
    set status = 'running', locked_by = p_worker, locked_until = now() + make_interval(secs => p_lease_seconds), attempts = j.attempts + 1
    from picked
    where j.id = picked.id
    returning j.*
  loop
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

create function private.running_job(p_workspace_id uuid, p_job_id uuid, p_kinds text[] default null)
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
  return v_job;
end;
$$;

create function api_v1.renew_job(p_job_id uuid, p_lease_seconds integer default 300)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.worker_workspace();
  v_until timestamptz;
begin
  perform private.running_job(v_workspace_id, p_job_id);
  update core.jobs set locked_until = now() + make_interval(secs => p_lease_seconds)
  where id = p_job_id
  returning locked_until into v_until;
  return v_until;
end;
$$;

create function private.finish_send(p_job core.jobs, p_result jsonb)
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
  if p_job.payload ->> 'action' = 'send' then
    perform private.record_sent(p_job.workspace_id, v_message_id, coalesce((p_result ->> 'sent_at')::timestamptz, now()));
  end if;
end;
$$;

create function private.apply_enrich_result(p_job core.jobs, p_result jsonb)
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
        p_job.workspace_id, (v_item -> 'values') || jsonb_build_object('source', 'maps search'), coalesce(v_item -> 'presences', '[]'), 'crawl'
      );
      if p_job.payload ->> 'campaign_id' is not null then
        perform private.enroll(p_job.workspace_id, (p_job.payload ->> 'campaign_id')::uuid, array[v_company_id], null, 'maps search');
      end if;
    end loop;
  elsif p_job.company_id is not null and p_result ? 'values' then
    perform private.write_fields(p_job.workspace_id, 'company', p_job.company_id, p_result -> 'values', 'ai', null, p_job.enricher_id);
    perform private.requalify_company(p_job.workspace_id, p_job.company_id);
  end if;
end;
$$;

create function private.apply_backfill_result(p_job core.jobs, p_result jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_field_key text := (
    select f.key from core.signals s join core.field_definitions f on f.workspace_id = s.workspace_id and f.id = s.field_definition_id
    where s.workspace_id = p_job.workspace_id and s.id = (p_job.payload ->> 'signal_id')::uuid
  );
begin
  if jsonb_typeof(p_result -> 'matched') is distinct from 'boolean' then
    perform private.invalid('backfill_result_required');
  end if;
  perform private.write_fields(
    p_job.workspace_id, 'company', p_job.company_id, jsonb_build_object(v_field_key, p_result -> 'matched'), 'crawl',
    null, null, (p_job.payload ->> 'crawl_run_id')::uuid
  );
end;
$$;

create function api_v1.complete_job(p_job_id uuid, p_result jsonb default '{}')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.worker_workspace();
  v_job core.jobs := private.running_job(v_workspace_id, p_job_id);
  v_result jsonb := coalesce(p_result, '{}');
begin
  case v_job.kind
    when 'send' then perform private.finish_send(v_job, v_result);
    when 'enrich' then perform private.apply_enrich_result(v_job, v_result);
    when 'backfill' then perform private.apply_backfill_result(v_job, v_result);
    else null;
  end case;
  update core.jobs set result = v_result where id = p_job_id;
  perform private.mark_job(p_job_id, 'done', null);
end;
$$;

create function api_v1.fail_job(p_job_id uuid, p_error text, p_retry boolean default true)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.worker_workspace();
  v_job core.jobs := private.running_job(v_workspace_id, p_job_id);
begin
  if coalesce(btrim(p_error), '') = '' then
    perform private.invalid('error_required');
  end if;
  if not coalesce(p_retry, true) then
    return (private.mark_job(p_job_id, 'failed', p_error)).status;
  end if;
  if v_job.attempts >= v_job.max_attempts then
    return (private.mark_job(p_job_id, 'dead', p_error)).status;
  end if;
  return (private.mark_job(p_job_id, 'queued', p_error, now() + private.retry_delay(v_job.attempts))).status;
end;
$$;

create function api_v1.save_crawl_run(p_job_id uuid, p_values jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.worker_workspace();
  v_job core.jobs := private.running_job(v_workspace_id, p_job_id, array['crawl']);
  v_values jsonb := private.require_object(p_values);
  v_run core.crawl_runs;
  v_signal_values jsonb;
begin
  insert into core.crawl_runs (
    workspace_id, presence_id, job_id, scrape_profile_id, config, status, error, signals, extracts, stats,
    raw_path, raw_bytes, screenshots, started_at, finished_at
  )
  values (
    v_workspace_id, v_job.presence_id, v_job.id, v_job.scrape_profile_id,
    coalesce(v_values -> 'config', '{}'), v_values ->> 'status', v_values ->> 'error',
    coalesce(v_values -> 'signals', '{}'), coalesce(v_values -> 'extracts', '{}'), coalesce(v_values -> 'stats', '{}'),
    v_values ->> 'raw_path', (v_values ->> 'raw_bytes')::integer, coalesce(v_values -> 'screenshots', '[]'),
    (v_values ->> 'started_at')::timestamptz, coalesce((v_values ->> 'finished_at')::timestamptz, now())
  )
  returning * into v_run;

  select coalesce(jsonb_object_agg(f.key, (v_run.signals ->> s.name)::boolean), '{}')
  into v_signal_values
  from core.signals s
  join core.field_definitions f on f.workspace_id = s.workspace_id and f.id = s.field_definition_id
  where s.workspace_id = v_workspace_id and jsonb_typeof(v_run.signals -> s.name) = 'boolean';

  if v_job.company_id is not null and v_run.status = 'done' then
    perform private.write_fields(
      v_workspace_id, 'company', v_job.company_id, v_signal_values || coalesce(v_values -> 'facts', '{}'), 'crawl',
      null, null, v_run.id
    );
  end if;
  perform private.record_activity(
    v_workspace_id, 'crawl.finished',
    jsonb_strip_nulls(jsonb_build_object('company_id', v_job.company_id)),
    jsonb_build_object('crawl_run_id', v_run.id, 'company_id', v_job.company_id, 'presence_id', v_run.presence_id, 'status', v_run.status)
  );
  if v_job.company_id is not null and v_run.status = 'done' then
    perform private.queue_triggered_enrichers(v_workspace_id, v_job.company_id, 'after_crawl');
    perform private.requalify_company(v_workspace_id, v_job.company_id);
  end if;
  return v_run.id;
exception
  when check_violation then
    perform private.invalid('invalid_crawl_run');
    return null;
end;
$$;

create function api_v1.save_registry_result(p_job_id uuid, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.worker_workspace();
  v_job core.jobs := private.running_job(v_workspace_id, p_job_id, array['registry']);
  v_data jsonb := private.require_object(p_data);
  v_country text := private.require_country(v_data ->> 'country');
begin
  if v_country is null or jsonb_typeof(v_data -> 'values') is distinct from 'object' or v_data -> 'values' = '{}'::jsonb then
    perform private.invalid('registry_result_empty');
  end if;
  insert into core.registry_cache (country, id_kind, id_value, data, fetched_at)
  select v_country, k.kind, k.value, v_data, now()
  from (values ('tax', v_data ->> 'tax_no'), ('reg', v_data ->> 'reg_no')) k(kind, value)
  where k.value is not null
  on conflict (country, id_kind, id_value) do update set data = excluded.data, fetched_at = excluded.fetched_at;
  perform private.write_fields(v_workspace_id, 'company', v_job.company_id, v_data -> 'values', 'registry', v_data ->> 'source_url', v_job.enricher_id);
  perform private.requalify_company(v_workspace_id, v_job.company_id);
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

create function api_v1.save_messages(p_sender_identity_id uuid, p_messages jsonb, p_cursor text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.worker_workspace();
  v_item jsonb;
  v_enrollment core.enrollments;
  v_contact_id uuid;
  v_message_id uuid;
  v_count integer := 0;
begin
  perform private.require_row(v_workspace_id, 'sender_identities', p_sender_identity_id, 'sender_identity_not_found');
  for v_item in select jsonb_array_elements(private.require_array(p_messages)) loop
    if coalesce(v_item ->> 'provider_message_id', '') = '' then
      perform private.invalid('provider_message_id_required');
    end if;
    v_enrollment := private.match_enrollment(v_workspace_id, p_sender_identity_id, v_item);
    v_contact_id := coalesce(
      v_enrollment.contact_id,
      (select c.id from core.contacts c where c.workspace_id = v_workspace_id and c.merged_into_id is null
         and lower(c.email::text) = lower(v_item ->> 'from_email'))
    );
    insert into core.messages (
      workspace_id, enrollment_id, contact_id, company_id, sender_identity_id, direction, status, to_email, subject, body,
      provider_message_id, rfc822_message_id, in_reply_to, thread_id, sent_at
    )
    values (
      v_workspace_id, v_enrollment.id, v_contact_id, v_enrollment.company_id, p_sender_identity_id, 'in', 'received',
      v_item ->> 'to_email', v_item ->> 'subject', v_item ->> 'body', v_item ->> 'provider_message_id',
      v_item ->> 'rfc822_message_id', v_item ->> 'in_reply_to', v_item ->> 'thread_id', (v_item ->> 'received_at')::timestamptz
    )
    on conflict (workspace_id, sender_identity_id, provider_message_id) where provider_message_id is not null do nothing
    returning id into v_message_id;
    continue when v_message_id is null;
    v_count := v_count + 1;
    perform private.record_activity(
      v_workspace_id, 'message.received',
      jsonb_strip_nulls(jsonb_build_object('enrollment_id', v_enrollment.id, 'contact_id', v_contact_id)),
      jsonb_build_object('message_id', v_message_id, 'enrollment_id', v_enrollment.id, 'sender_identity_id', p_sender_identity_id, 'thread_id', v_item ->> 'thread_id')
    );
    if v_enrollment.id is not null then
      update core.enrollments set next_action_at = null where workspace_id = v_workspace_id and id = v_enrollment.id;
      perform private.apply_campaign_stage(v_workspace_id, v_enrollment.id, 'stage_on_reply');
    end if;
  end loop;
  update core.mail_accounts set sync_cursor = coalesce(p_cursor, sync_cursor)
  where workspace_id = v_workspace_id and id = (select mail_account_id from core.sender_identities where id = p_sender_identity_id);
  return v_count;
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
  v_message_id uuid;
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
    v_step := private.next_step(v_enrollment.workspace_id, v_enrollment);
    continue when v_step.id is null;
    if v_step.channel = 'call' then
      insert into core.tasks (workspace_id, enrollment_id, step_id, kind, due_at, owner_id)
      values (v_enrollment.workspace_id, v_enrollment.id, v_step.id, 'call', now(), v_enrollment.owner_id);
      update core.enrollments set current_step_id = v_step.id where id = v_enrollment.id;
    else
      begin
        v_message_id := private.draft_message(v_enrollment.workspace_id, v_enrollment.id, v_step.id);
      exception
        when invalid_parameter_value then
          insert into core.tasks (workspace_id, enrollment_id, step_id, kind, due_at, owner_id, notes)
          values (v_enrollment.workspace_id, v_enrollment.id, v_step.id, 'todo', now(), v_enrollment.owner_id, sqlerrm);
      end;
    end if;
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
    if v_job.attempts >= v_job.max_attempts then
      perform private.mark_job(v_job.id, 'dead', 'lease_expired');
    else
      perform private.mark_job(v_job.id, 'queued', 'lease_expired', now());
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

create function private.queue_due_recrawls()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_presence record;
  v_count integer := 0;
begin
  for v_presence in
    select p.workspace_id, p.id, p.company_id, p.identifier_norm, p.url
    from core.presences p
    join core.workspaces w on w.id = p.workspace_id
    join core.companies c on c.workspace_id = p.workspace_id and c.id = p.company_id
    where p.kind = 'domain' and c.merged_into_id is null and c.archived_at is null
      and (w.settings ->> 'recrawl_after_days') is not null
      and coalesce(
        (select max(r.finished_at) from core.crawl_runs r where r.workspace_id = p.workspace_id and r.presence_id = p.id),
        '-infinity'
      ) < now() - make_interval(days => (w.settings ->> 'recrawl_after_days')::integer)
  loop
    if private.enqueue_job(
      v_presence.workspace_id, 'crawl', private.job_key('crawl', v_presence.id::text),
      p_payload => jsonb_build_object('identifier', v_presence.identifier_norm, 'url', v_presence.url),
      p_company_id => v_presence.company_id,
      p_presence_id => v_presence.id,
      p_scrape_profile_id => private.default_scrape_profile(v_presence.workspace_id)
    ) is not null then
      v_count := v_count + 1;
    end if;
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

select cron.schedule('reclaim-expired-jobs', '* * * * *', 'select private.reclaim_expired_jobs()');
select cron.schedule('schedule-due-steps', '*/5 * * * *', 'select private.schedule_due_steps()');
select cron.schedule('queue-gmail-sync', '*/5 * * * *', 'select private.queue_gmail_sync()');
select cron.schedule('queue-due-recrawls', '17 3 * * *', 'select private.queue_due_recrawls()');

grant execute on all functions in schema api_v1 to authenticated;
