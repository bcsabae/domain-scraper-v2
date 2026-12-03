create function private.default_scrape_profile(p_workspace_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$ select id from core.scrape_profiles where workspace_id = p_workspace_id and is_default $$;

create function private.enqueue_crawl(p_workspace_id uuid, p_presence core.presences, p_profile_id uuid)
returns uuid
language sql
set search_path = ''
as $$
  select private.enqueue_job(
    p_workspace_id, 'crawl', private.job_key('crawl', p_presence.id::text),
    p_payload => jsonb_build_object('identifier', p_presence.identifier_norm, 'url', p_presence.url),
    p_company_id => p_presence.company_id,
    p_presence_id => p_presence.id,
    p_scrape_profile_id => p_profile_id
  )
$$;

create function private.queue_crawl(p_workspace_id uuid, p_company_ids uuid[], p_profile_id uuid)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_profile_id uuid := coalesce(p_profile_id, private.default_scrape_profile(p_workspace_id));
  v_company_id uuid;
  v_presence core.presences;
  v_count integer := 0;
begin
  if p_profile_id is not null then
    perform private.require_row(p_workspace_id, 'scrape_profiles', p_profile_id, 'scrape_profile_not_found');
  end if;
  foreach v_company_id in array coalesce(p_company_ids, '{}') loop
    perform private.require_subject(p_workspace_id, 'company', v_company_id);
    for v_presence in
      select * from core.presences where workspace_id = p_workspace_id and company_id = v_company_id and kind = 'domain'
    loop
      if private.enqueue_crawl(p_workspace_id, v_presence, v_profile_id) is not null then
        v_count := v_count + 1;
      end if;
    end loop;
  end loop;
  return v_count;
end;
$$;

create function api_v1.queue_crawl(p_company_ids uuid[], p_profile_id uuid default null)
returns integer
language sql
security definer
set search_path = ''
begin atomic
  select private.queue_crawl(private.user_workspace(), p_company_ids, p_profile_id);
end;

create function private.enricher_job_kind(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$ select case p_kind when 'registry' then 'registry' else 'enrich' end $$;

create function private.recently_enriched(p_workspace_id uuid, p_enricher core.enrichers, p_company_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_enricher.refresh_after is not null and exists (
    select 1 from core.jobs j
    where j.workspace_id = p_workspace_id and j.enricher_id = p_enricher.id and j.company_id = p_company_id
      and j.status = 'done' and j.updated_at > now() - p_enricher.refresh_after
  )
$$;

create function private.run_enricher(p_workspace_id uuid, p_enricher_id uuid, p_company_ids uuid[])
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_enricher core.enrichers;
  v_company_id uuid;
  v_count integer := 0;
begin
  select * into v_enricher from core.enrichers where workspace_id = p_workspace_id and id = p_enricher_id;
  if v_enricher.id is null then
    perform private.not_found('enricher_not_found');
  end if;
  if not v_enricher.enabled then
    perform private.invalid('enricher_disabled');
  end if;
  foreach v_company_id in array coalesce(p_company_ids, '{}') loop
    perform private.require_subject(p_workspace_id, 'company', v_company_id);
    if private.matches_condition(v_enricher.condition, private.company_data(p_workspace_id, v_company_id))
       and not private.recently_enriched(p_workspace_id, v_enricher, v_company_id)
       and private.enqueue_job(
         p_workspace_id, private.enricher_job_kind(v_enricher.kind), private.job_key('enrich', v_enricher.id::text, v_company_id::text),
         p_company_id => v_company_id,
         p_enricher_id => v_enricher.id
       ) is not null then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

create function api_v1.run_enricher(p_enricher_id uuid, p_company_ids uuid[])
returns integer
language sql
security definer
set search_path = ''
begin atomic
  select private.run_enricher(private.user_workspace(), p_enricher_id, p_company_ids);
end;

create function api_v1.backfill_signal(p_signal_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_run record;
  v_count integer := 0;
begin
  perform private.require_row(v_workspace_id, 'signals', p_signal_id, 'signal_not_found');
  for v_run in
    select distinct on (r.presence_id) r.id, r.presence_id, p.company_id
    from core.crawl_runs r
    join core.presences p on p.workspace_id = r.workspace_id and p.id = r.presence_id
    where r.workspace_id = v_workspace_id and r.raw_path is not null
    order by r.presence_id, r.created_at desc
  loop
    if private.enqueue_job(
      v_workspace_id, 'backfill', private.job_key('backfill', p_signal_id::text, v_run.id::text),
      p_payload => jsonb_build_object('signal_id', p_signal_id, 'crawl_run_id', v_run.id),
      p_company_id => v_run.company_id,
      p_presence_id => v_run.presence_id
    ) is not null then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

create function api_v1.maps_search(p_query text, p_location text default null, p_campaign_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_enricher_id uuid;
  v_job_id uuid;
begin
  if coalesce(btrim(p_query), '') = '' then
    perform private.invalid('query_required');
  end if;
  if p_campaign_id is not null then
    perform private.require_row(v_workspace_id, 'campaigns', p_campaign_id, 'campaign_not_found');
  end if;
  select id into v_enricher_id from core.enrichers
  where workspace_id = v_workspace_id and kind = 'maps' and enabled
  order by created_at limit 1;
  if v_enricher_id is null then
    perform private.invalid('maps_enricher_missing');
  end if;
  v_job_id := private.enqueue_job(
    v_workspace_id, 'enrich', private.job_key('maps', md5(concat_ws('|', btrim(p_query), btrim(p_location), p_campaign_id))),
    p_payload => jsonb_strip_nulls(jsonb_build_object('query', btrim(p_query), 'location', btrim(p_location), 'campaign_id', p_campaign_id)),
    p_enricher_id => v_enricher_id
  );
  if v_job_id is null then
    perform private.invalid('maps_search_already_queued');
  end if;
  return v_job_id;
end;
$$;

create function api_v1.trigger_webhook(p_webhook_id uuid, p_subject jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_webhook core.webhooks;
begin
  select * into v_webhook from core.webhooks where workspace_id = v_workspace_id and id = p_webhook_id;
  if v_webhook.id is null then
    perform private.not_found('webhook_not_found');
  end if;
  if v_webhook.event <> 'manual' then
    perform private.invalid('webhook_not_manual');
  end if;
  return private.enqueue_job(
    v_workspace_id, 'webhook', null,
    p_payload => jsonb_build_object('webhook_id', p_webhook_id, 'event', 'manual', 'subject', private.require_subject_object(v_workspace_id, p_subject)),
    p_company_id => private.subject_id(p_subject, 'company')
  );
end;
$$;

grant execute on all functions in schema api_v1 to authenticated;
