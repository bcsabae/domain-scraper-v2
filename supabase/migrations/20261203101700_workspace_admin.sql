create view api_v1.workspaces with (security_invoker = on) as
select w.id, w.name, private.my_role(w.id) as role, w.settings - 'ingest_key_hash' as settings, w.created_at, w.updated_at
from core.workspaces w;

create function private.workspace_settings_schema()
returns json
language sql
immutable
set search_path = ''
as $$
  select '{
    "type": "object",
    "additionalProperties": false,
    "properties": {
      "recrawl_after_days": {"type": ["integer", "null"], "minimum": 1, "maximum": 9999},
      "ingest_per_minute": {"type": ["integer", "null"], "minimum": 1, "maximum": 99999},
      "ingest_campaign_id": {"type": ["string", "null"], "pattern": "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"},
      "packs": {"type": "object", "additionalProperties": {"type": "integer", "minimum": 1}}
    }
  }'::json
$$;

create function api_v1.update_workspace_settings(p_values jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_settings jsonb;
begin
  perform private.require_owner(v_workspace_id);
  if not extensions.jsonb_matches_schema(private.workspace_settings_schema(), private.require_object(p_values)) then
    perform private.invalid('invalid_workspace_settings');
  end if;
  if p_values ->> 'ingest_campaign_id' is not null then
    perform private.require_row(v_workspace_id, 'campaigns', (p_values ->> 'ingest_campaign_id')::uuid, 'campaign_not_found');
  end if;
  update core.workspaces
  set settings = jsonb_strip_nulls(
    settings || (p_values - 'packs')
    || case when p_values ? 'packs' then jsonb_build_object('packs', coalesce(settings -> 'packs', '{}') || (p_values -> 'packs')) else '{}' end
  )
  where id = v_workspace_id
  returning settings - 'ingest_key_hash' into v_settings;
  return v_settings;
end;
$$;

create function private.erase_traces(p_workspace_id uuid, p_markers text[])
returns void
language plpgsql
set search_path = ''
as $$
begin
  delete from core.jobs j
  where j.workspace_id = p_workspace_id
    and exists (select 1 from unnest(p_markers) m where m is not null and strpos(lower(j.payload::text || coalesce(j.result::text, '')), lower(m)) > 0);
  delete from core.ingest_submissions s
  where s.workspace_id = p_workspace_id
    and exists (select 1 from unnest(p_markers) m where m is not null and strpos(lower(s.payload::text || coalesce(s.result::text, '')), lower(m)) > 0);
end;
$$;

create function private.suppress_contacts(p_workspace_id uuid, p_contact_ids uuid[], p_reason text)
returns void
language sql
set search_path = ''
begin atomic
  insert into core.suppressions (workspace_id, kind, value, reason)
  select c.workspace_id, 'email', lower(c.email::text), p_reason from core.contacts c
  where c.workspace_id = p_workspace_id and c.id = any (p_contact_ids) and c.email is not null
  on conflict (workspace_id, kind, value) do nothing;
end;

create function api_v1.erase_contact(p_contact_id uuid, p_suppress boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_ids uuid[];
begin
  perform private.require_owner(v_workspace_id);
  perform private.require_row(v_workspace_id, 'contacts', p_contact_id, 'contact_not_found');
  v_ids := array(select id from core.contacts where workspace_id = v_workspace_id and (id = p_contact_id or merged_into_id = p_contact_id));
  if p_suppress then
    perform private.suppress_contacts(v_workspace_id, v_ids, 'erased');
  end if;
  perform private.erase_traces(
    v_workspace_id,
    array(select id::text from unnest(v_ids) id) || array(select email::text from core.contacts where id = any (v_ids) and email is not null)
  );
  update core.companies set primary_contact_id = null where workspace_id = v_workspace_id and primary_contact_id = any (v_ids);
  delete from core.contacts where workspace_id = v_workspace_id and id = any (v_ids) and merged_into_id is not null;
  delete from core.contacts where workspace_id = v_workspace_id and id = p_contact_id;
end;
$$;

create function api_v1.erase_company(p_company_id uuid, p_suppress boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_company_ids uuid[];
  v_contact_ids uuid[];
begin
  perform private.require_owner(v_workspace_id);
  perform private.require_row(v_workspace_id, 'companies', p_company_id, 'company_not_found');
  v_company_ids := array(select id from core.companies where workspace_id = v_workspace_id and (id = p_company_id or merged_into_id = p_company_id));
  v_contact_ids := array(select id from core.contacts where workspace_id = v_workspace_id and company_id = any (v_company_ids));
  if p_suppress then
    perform private.suppress_contacts(v_workspace_id, v_contact_ids, 'erased');
  end if;
  perform private.erase_traces(
    v_workspace_id,
    array(select id::text from unnest(v_company_ids || v_contact_ids) id)
      || array(select email::text from core.contacts where id = any (v_contact_ids) and email is not null)
      || array(select identifier_norm from core.presences where company_id = any (v_company_ids))
  );
  delete from core.companies where workspace_id = v_workspace_id and id = p_company_id;
end;
$$;

create function private.retention_days()
returns table (ingest_submissions integer, finished_jobs integer)
language sql
immutable
set search_path = ''
as $$ values (30, 90) $$;

create function private.purge_old_records()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_submissions integer;
  v_jobs integer;
begin
  delete from core.ingest_submissions
  where created_at < now() - make_interval(days => (select ingest_submissions from private.retention_days()));
  get diagnostics v_submissions = row_count;
  delete from core.jobs
  where status in ('done', 'failed', 'cancelled', 'dead')
    and updated_at < now() - make_interval(days => (select finished_jobs from private.retention_days()));
  get diagnostics v_jobs = row_count;
  return v_submissions + v_jobs;
end;
$$;

create function private.drop_mailbox_secret()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from vault.secrets where name = old.secret_ref;
  return null;
end;
$$;

create trigger mail_accounts_drop_secret
  after delete on core.mail_accounts
  for each row when (old.secret_ref is not null) execute function private.drop_mailbox_secret();

create function private.drop_workspace_secrets()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from vault.secrets where starts_with(name, old.id || ':');
  return null;
end;
$$;

create trigger workspaces_drop_secrets
  after delete on core.workspaces
  for each row execute function private.drop_workspace_secrets();

grant execute on function private.my_role(uuid) to authenticated;
grant select on api_v1.workspaces to authenticated;
