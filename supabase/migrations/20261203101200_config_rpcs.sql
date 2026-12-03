create function api_v1.save_pipeline(p_values jsonb)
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
      insert into core.stages (workspace_id, pipeline_id, key, label, position, kind)
      values (v_workspace_id, v_id, v_stage ->> 'key', coalesce(v_stage ->> 'label', v_stage ->> 'key'), v_position, coalesce(v_stage ->> 'kind', 'open'))
      on conflict (workspace_id, pipeline_id, key)
      do update set label = excluded.label, position = excluded.position, kind = excluded.kind;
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

create function private.require_field_key(p_workspace_id uuid, p_entity text, p_key text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  perform private.field_spec(p_workspace_id, p_entity, null, p_key);
end;
$$;

create function private.require_profile_config(p_workspace_id uuid, p_config jsonb)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not extensions.jsonb_matches_schema(private.scrape_profile_config_schema(), p_config) then
    perform private.invalid('invalid_profile_config');
  end if;
  if (p_config #>> '{crawl,request_delay_ms,0}')::integer > (p_config #>> '{crawl,request_delay_ms,1}')::integer then
    perform private.invalid('invalid_profile_config', 'request_delay_ms');
  end if;
  if (p_config #>> '{crawl,preferred_budget}')::integer >= (p_config #>> '{crawl,max_pages}')::integer then
    perform private.invalid('invalid_profile_config', 'preferred_budget');
  end if;
  perform private.require_field_key(p_workspace_id, 'company', key) from jsonb_object_keys(coalesce(p_config -> 'facts', '{}')) key;
end;
$$;

create function api_v1.save_scrape_profile(p_values jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_values jsonb := private.require_object(p_values);
  v_id uuid := coalesce((v_values ->> 'id')::uuid, (select x.id from core.scrape_profiles x where x.workspace_id = v_workspace_id and x.name = v_values ->> 'name'));
  v_first boolean := not exists (select 1 from core.scrape_profiles where workspace_id = v_workspace_id);
  v_default boolean := coalesce((v_values ->> 'is_default')::boolean, v_first);
begin
  if v_values ? 'config' then
    perform private.require_profile_config(v_workspace_id, v_values -> 'config');
  end if;
  if v_values ? 'secret_refs' then
    perform private.require_object(v_values -> 'secret_refs');
    perform private.require_secret_ref(v_workspace_id, 'profile', value) from jsonb_each_text(v_values -> 'secret_refs');
    if (v_values -> 'secret_refs') is distinct from coalesce((select secret_refs from core.scrape_profiles where workspace_id = v_workspace_id and id = v_id), '{}'::jsonb) then
      perform private.require_owner(v_workspace_id);
    end if;
  end if;
  set constraints all deferred;
  if v_default then
    update core.scrape_profiles set is_default = false where workspace_id = v_workspace_id and is_default and id is distinct from v_id;
  end if;
  if v_id is null then
    insert into core.scrape_profiles (workspace_id, name, is_default, config, secret_refs)
    values (v_workspace_id, v_values ->> 'name', v_default, coalesce(v_values -> 'config', '{}'), coalesce(v_values -> 'secret_refs', '{}'))
    returning id into v_id;
  else
    perform private.require_row(v_workspace_id, 'scrape_profiles', v_id, 'scrape_profile_not_found');
    update core.scrape_profiles
    set name = coalesce(v_values ->> 'name', name),
        is_default = coalesce((v_values ->> 'is_default')::boolean, is_default),
        config = coalesce(v_values -> 'config', config),
        secret_refs = coalesce(v_values -> 'secret_refs', secret_refs)
    where workspace_id = v_workspace_id and id = v_id;
  end if;
  set constraints all immediate;
  return v_id;
end;
$$;

create function private.signal_field(p_workspace_id uuid, p_key text, p_label text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select id into v_id from core.field_definitions
  where workspace_id = p_workspace_id and entity = 'company' and key = p_key and campaign_id is null;
  if v_id is null then
    perform private.require_field_definition('company', p_key, p_label, 'boolean', '{}', null);
    insert into core.field_definitions (workspace_id, entity, key, label, type)
    values (p_workspace_id, 'company', p_key, p_label, 'boolean')
    returning id into v_id;
  end if;
  return v_id;
end;
$$;

create function api_v1.save_signal(p_values jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_values jsonb := private.require_object(p_values);
  v_id uuid := coalesce((v_values ->> 'id')::uuid, (select x.id from core.signals x where x.workspace_id = v_workspace_id and x.name = v_values ->> 'name'));
  v_field_id uuid;
begin
  if v_values ? 'kind' or v_values ? 'value' then
    if not coalesce(private.is_signal_value(
      coalesce(v_values ->> 'kind', (select kind from core.signals where id = v_id)),
      coalesce(v_values -> 'value', (select value from core.signals where id = v_id))
    ), false) then
      perform private.invalid('invalid_signal');
    end if;
  end if;
  if v_values ? 'target' and not coalesce(v_values ->> 'target' = any (private.signal_targets()), false) then
    perform private.invalid('invalid_signal_target', v_values ->> 'target');
  end if;
  if v_values ? 'field_key' then
    v_field_id := private.signal_field(v_workspace_id, v_values ->> 'field_key', coalesce(v_values ->> 'label', v_values ->> 'name'));
  end if;
  if v_id is null then
    if v_field_id is null then
      perform private.invalid('field_key_required');
    end if;
    insert into core.signals (workspace_id, name, field_definition_id, kind, value, target, fails_run, enabled)
    values (
      v_workspace_id, v_values ->> 'name', v_field_id, v_values ->> 'kind', v_values -> 'value',
      coalesce(v_values ->> 'target', 'text'), coalesce((v_values ->> 'fails_run')::boolean, false),
      coalesce((v_values ->> 'enabled')::boolean, true)
    )
    returning id into v_id;
  else
    perform private.require_row(v_workspace_id, 'signals', v_id, 'signal_not_found');
    update core.signals
    set name = coalesce(v_values ->> 'name', name),
        field_definition_id = coalesce(v_field_id, field_definition_id),
        kind = coalesce(v_values ->> 'kind', kind),
        value = coalesce(v_values -> 'value', value),
        target = coalesce(v_values ->> 'target', target),
        fails_run = coalesce((v_values ->> 'fails_run')::boolean, fails_run),
        enabled = coalesce((v_values ->> 'enabled')::boolean, enabled)
    where workspace_id = v_workspace_id and id = v_id;
  end if;
  return v_id;
end;
$$;

create function private.activate_template(p_workspace_id uuid, p_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_key text := (select key from core.templates where workspace_id = p_workspace_id and id = p_id);
begin
  if v_key is null then
    perform private.not_found('template_not_found');
  end if;
  update core.templates set active = false where workspace_id = p_workspace_id and key = v_key and active and id <> p_id;
  update core.templates set active = true where workspace_id = p_workspace_id and id = p_id;
end;
$$;

create function private.require_placeholders(p_text text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_bad text := (
    select string_agg(m[1], ',') from regexp_matches(p_text, '(\{\{[^}]*\}\})', 'g') m
    where m[1] !~ '^\{\{\s*[a-z][a-z0-9_]*\s*\}\}$'
  );
begin
  if v_bad is not null then
    perform private.invalid('invalid_placeholder', v_bad);
  end if;
end;
$$;

create function api_v1.save_template(p_values jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_values jsonb := private.require_object(p_values);
  v_key text := v_values ->> 'key';
  v_id uuid;
begin
  if v_key is null or v_key !~ '^[a-z0-9][a-z0-9_-]{0,62}$' then
    perform private.invalid('invalid_template_key', v_key);
  end if;
  if coalesce(btrim(v_values ->> 'body'), '') = '' or coalesce(btrim(v_values ->> 'subject'), '') = '' then
    perform private.invalid('template_text_required');
  end if;
  perform private.require_placeholders(coalesce(v_values ->> 'subject', '') || ' ' || coalesce(v_values ->> 'body', ''));
  perform pg_advisory_xact_lock(hashtextextended(v_workspace_id::text || 'template' || v_key, 0));
  insert into core.templates (workspace_id, key, version, channel, subject, body)
  values (
    v_workspace_id, v_key,
    coalesce((select max(version) from core.templates where workspace_id = v_workspace_id and key = v_key), 0) + 1,
    'email', v_values ->> 'subject', v_values ->> 'body'
  )
  returning id into v_id;
  if coalesce((v_values ->> 'activate')::boolean, true) then
    perform private.activate_template(v_workspace_id, v_id);
  end if;
  return v_id;
end;
$$;

create function api_v1.activate_template(p_id uuid)
returns void
language sql
security definer
set search_path = ''
begin atomic
  select private.activate_template(private.user_workspace(), p_id);
end;

create function api_v1.save_mail_account(p_provider text, p_login_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_id uuid;
begin
  insert into core.mail_accounts (workspace_id, provider, login_email)
  values (v_workspace_id, p_provider, p_login_email)
  on conflict (workspace_id, provider, login_email) do update set provider = excluded.provider
  returning id into v_id;
  return v_id;
end;
$$;

create function api_v1.save_sender_identity(p_values jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_values jsonb := private.require_object(p_values);
  v_id uuid := (v_values ->> 'id')::uuid;
begin
  if v_values ? 'mail_account_id' then
    perform private.require_row(v_workspace_id, 'mail_accounts', (v_values ->> 'mail_account_id')::uuid, 'mail_account_not_found');
  end if;
  if v_id is null then
    insert into core.sender_identities (workspace_id, mail_account_id, email, display_name, signature_html)
    values (v_workspace_id, (v_values ->> 'mail_account_id')::uuid, v_values ->> 'email', v_values ->> 'display_name', v_values ->> 'signature_html')
    returning id into v_id;
  else
    perform private.require_row(v_workspace_id, 'sender_identities', v_id, 'sender_identity_not_found');
    update core.sender_identities
    set mail_account_id = coalesce((v_values ->> 'mail_account_id')::uuid, mail_account_id),
        email = coalesce(v_values ->> 'email', email),
        display_name = case when v_values ? 'display_name' then v_values ->> 'display_name' else display_name end,
        signature_html = case when v_values ? 'signature_html' then v_values ->> 'signature_html' else signature_html end
    where workspace_id = v_workspace_id and id = v_id;
  end if;
  return v_id;
end;
$$;

create function api_v1.save_webhook(p_values jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_values jsonb := private.require_object(p_values);
  v_id uuid := (v_values ->> 'id')::uuid;
begin
  perform private.require_secret_ref(v_workspace_id, 'webhook', v_values ->> 'secret_ref');
  if (v_values ? 'secret_ref' and (v_values ->> 'secret_ref') is distinct from (select secret_ref from core.webhooks where workspace_id = v_workspace_id and id = v_id))
     or (v_values ? 'url' and exists (
       select 1 from core.webhooks w where w.workspace_id = v_workspace_id and w.id = v_id and w.secret_ref is not null and w.url is distinct from v_values ->> 'url'
     )) then
    perform private.require_owner(v_workspace_id);
  end if;
  if v_values ? 'url' and not coalesce(private.is_public_https_url(v_values ->> 'url'), false) then
    perform private.invalid('invalid_url');
  end if;
  if v_values ? 'event' and not coalesce(private.is_webhook_event(v_values ->> 'event'), false) then
    perform private.invalid('unknown_event', v_values ->> 'event');
  end if;
  if v_id is null then
    insert into core.webhooks (workspace_id, event, filter, options, url, secret_ref)
    values (v_workspace_id, v_values ->> 'event', coalesce(v_values -> 'filter', '{}'), coalesce(v_values -> 'options', '{}'), v_values ->> 'url', v_values ->> 'secret_ref')
    returning id into v_id;
  else
    perform private.require_row(v_workspace_id, 'webhooks', v_id, 'webhook_not_found');
    update core.webhooks
    set event = coalesce(v_values ->> 'event', event),
        filter = coalesce(v_values -> 'filter', filter),
        options = coalesce(v_values -> 'options', options),
        url = coalesce(v_values ->> 'url', url),
        secret_ref = case when v_values ? 'secret_ref' then v_values ->> 'secret_ref' else secret_ref end
    where workspace_id = v_workspace_id and id = v_id;
  end if;
  return v_id;
end;
$$;

create function api_v1.delete_webhook(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
begin
  delete from core.webhooks where workspace_id = v_workspace_id and id = p_id;
  if not found then
    perform private.not_found('webhook_not_found');
  end if;
end;
$$;

create function api_v1.save_enricher(p_values jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_values jsonb := private.require_object(p_values);
  v_id uuid := coalesce((v_values ->> 'id')::uuid, (select x.id from core.enrichers x where x.workspace_id = v_workspace_id and x.name = v_values ->> 'name'));
begin
  perform private.require_condition(v_values -> 'condition');
  if v_values ? 'config' and jsonb_typeof(v_values #> '{config,provider}') is distinct from 'string' then
    perform private.invalid('enricher_provider_required');
  end if;
  if v_id is null then
    insert into core.enrichers (workspace_id, kind, name, config, writes, condition, refresh_after, "trigger", enabled)
    values (
      v_workspace_id, v_values ->> 'kind', v_values ->> 'name', v_values -> 'config',
      coalesce(array(select jsonb_array_elements_text(v_values -> 'writes')), '{}'),
      nullif(v_values -> 'condition', 'null'::jsonb), (v_values ->> 'refresh_after')::interval,
      coalesce(v_values ->> 'trigger', 'manual'), coalesce((v_values ->> 'enabled')::boolean, true)
    )
    returning id into v_id;
  else
    perform private.require_row(v_workspace_id, 'enrichers', v_id, 'enricher_not_found');
    update core.enrichers
    set name = coalesce(v_values ->> 'name', name),
        config = coalesce(v_values -> 'config', config),
        writes = case when v_values ? 'writes' then array(select jsonb_array_elements_text(v_values -> 'writes')) else writes end,
        condition = case when v_values ? 'condition' then nullif(v_values -> 'condition', 'null'::jsonb) else condition end,
        refresh_after = case when v_values ? 'refresh_after' then (v_values ->> 'refresh_after')::interval else refresh_after end,
        "trigger" = coalesce(v_values ->> 'trigger', "trigger"),
        enabled = coalesce((v_values ->> 'enabled')::boolean, enabled)
    where workspace_id = v_workspace_id and id = v_id;
  end if;
  return v_id;
end;
$$;

create function api_v1.save_qualification_rules(p_campaign_id uuid, p_rules jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_pipeline_id uuid := (select pipeline_id from core.campaigns where workspace_id = v_workspace_id and id = p_campaign_id);
  v_rule jsonb;
  v_position integer := 0;
begin
  if v_pipeline_id is null then
    perform private.not_found('campaign_not_found');
  end if;
  delete from core.qualification_rules where workspace_id = v_workspace_id and campaign_id = p_campaign_id;
  for v_rule in select jsonb_array_elements(private.require_array(p_rules)) loop
    perform private.require_condition(v_rule -> 'condition');
    insert into core.qualification_rules (workspace_id, campaign_id, pipeline_id, position, condition, stage_id, outcome_reason)
    values (
      v_workspace_id, p_campaign_id, v_pipeline_id, v_position, coalesce(v_rule -> 'condition', '{}'),
      (private.stage_by_key(v_workspace_id, v_pipeline_id, v_rule ->> 'stage_key')).id, v_rule ->> 'outcome_reason'
    );
    v_position := v_position + 1;
  end loop;
end;
$$;

create function api_v1.save_sequence_steps(p_campaign_id uuid, p_steps jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_step jsonb;
  v_position integer := 0;
  v_ids uuid[] := '{}';
  v_id uuid;
begin
  perform private.require_row(v_workspace_id, 'campaigns', p_campaign_id, 'campaign_not_found');
  set constraints all deferred;
  for v_step in select jsonb_array_elements(private.require_array(p_steps)) loop
    if not coalesce(v_step ->> 'channel' = any (private.step_channels()), false) then
      perform private.invalid('invalid_step_channel', v_step ->> 'channel');
    end if;
    if v_step ->> 'channel' = 'email' and v_step ->> 'template_id' is null then
      perform private.invalid('template_required');
    end if;
    if coalesce((v_step ->> 'delay_days')::integer, 0) < 0 then
      perform private.invalid('invalid_delay');
    end if;
    if v_step ->> 'template_id' is not null then
      perform private.require_row(v_workspace_id, 'templates', (v_step ->> 'template_id')::uuid, 'template_not_found');
    end if;
    v_id := (v_step ->> 'id')::uuid;
    if v_id is null then
      insert into core.sequence_steps (workspace_id, campaign_id, position, channel, delay_days, template_id)
      values (v_workspace_id, p_campaign_id, v_position, v_step ->> 'channel', coalesce((v_step ->> 'delay_days')::integer, 0), (v_step ->> 'template_id')::uuid)
      returning id into v_id;
    else
      update core.sequence_steps
      set position = v_position, channel = v_step ->> 'channel', delay_days = coalesce((v_step ->> 'delay_days')::integer, 0),
          template_id = (v_step ->> 'template_id')::uuid
      where workspace_id = v_workspace_id and campaign_id = p_campaign_id and id = v_id;
      if not found then
        perform private.not_found('step_not_found');
      end if;
    end if;
    v_ids := v_ids || v_id;
    v_position := v_position + 1;
  end loop;
  delete from core.sequence_steps where workspace_id = v_workspace_id and campaign_id = p_campaign_id and not id = any (v_ids);
  set constraints all immediate;
end;
$$;

create function api_v1.save_segment(p_values jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_values jsonb := private.require_object(p_values);
  v_id uuid := (v_values ->> 'id')::uuid;
begin
  perform private.require_condition(v_values -> 'filter');
  if v_id is null then
    insert into core.segments (workspace_id, name, kind, filter, view)
    values (v_workspace_id, v_values ->> 'name', v_values ->> 'kind', v_values -> 'filter', coalesce(v_values -> 'view', '{}'))
    returning id into v_id;
  else
    perform private.require_row(v_workspace_id, 'segments', v_id, 'segment_not_found');
    update core.segments
    set name = coalesce(v_values ->> 'name', name),
        filter = case when kind = 'filter' then coalesce(v_values -> 'filter', filter) else filter end,
        view = coalesce(v_values -> 'view', view)
    where workspace_id = v_workspace_id and id = v_id;
  end if;
  return v_id;
end;
$$;

create function api_v1.add_to_segment(p_segment_id uuid, p_company_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_company_id uuid;
begin
  perform private.require_row(v_workspace_id, 'segments', p_segment_id, 'segment_not_found');
  foreach v_company_id in array coalesce(p_company_ids, '{}') loop
    perform private.require_subject(v_workspace_id, 'company', v_company_id);
    insert into core.segment_members (workspace_id, segment_id, company_id)
    values (v_workspace_id, p_segment_id, v_company_id)
    on conflict do nothing;
  end loop;
end;
$$;

create function api_v1.remove_from_segment(p_segment_id uuid, p_company_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
begin
  delete from core.segment_members
  where workspace_id = v_workspace_id and segment_id = p_segment_id and company_id = any (p_company_ids);
end;
$$;

create function api_v1.update_field(p_id uuid, p_label text default null, p_options jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_field core.field_definitions;
begin
  select * into v_field from core.field_definitions where workspace_id = v_workspace_id and id = p_id;
  if v_field.id is null then
    perform private.not_found('field_not_found');
  end if;
  perform private.require_field_definition(
    v_field.entity, v_field.key, coalesce(p_label, v_field.label), v_field.type, coalesce(p_options, v_field.options), v_field.campaign_id
  );
  update core.field_definitions
  set label = coalesce(p_label, label), options = coalesce(p_options, options)
  where workspace_id = v_workspace_id and id = p_id;
end;
$$;
