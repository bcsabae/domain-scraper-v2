create table core.ingest_submissions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  result jsonb,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id)
);

create index ingest_submissions_recent_idx on core.ingest_submissions (workspace_id, created_at desc);

select private.setup_tenant_tables(array['core.ingest_submissions']::regclass[]);

create function private.hash_token(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$ select encode(sha256(convert_to(p_token, 'UTF8')), 'hex') $$;

create function private.new_token()
returns text
language sql
volatile
set search_path = ''
as $$ select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') $$;

create function private.secret_name(p_workspace_id uuid, p_kind text, p_key text)
returns text
language sql
immutable
set search_path = ''
as $$ select p_workspace_id || ':' || p_kind || ':' || p_key $$;

create function private.oauth_state_secret(p_state text)
returns text
language sql
immutable
set search_path = ''
as $$ select 'oauth_state:' || private.hash_token(coalesce(p_state, '')) $$;

create function private.require_secret_ref(p_workspace_id uuid, p_kind text, p_ref text)
returns text
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_ref is not null and not starts_with(p_ref, private.secret_name(p_workspace_id, p_kind, '')) then
    perform private.invalid('invalid_secret_ref', p_ref);
  end if;
  return p_ref;
end;
$$;

create function private.put_secret(p_name text, p_value text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid := (select id from vault.secrets where name = p_name);
begin
  if v_id is null then
    perform vault.create_secret(p_value, p_name, '');
  else
    perform vault.update_secret(v_id, p_value, p_name, '');
  end if;
  return p_name;
end;
$$;

create function private.take_secret(p_name text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_value text := (select decrypted_secret from vault.decrypted_secrets where name = p_name);
begin
  delete from vault.secrets where name = p_name;
  return v_value;
end;
$$;

create function private.purge_expired_oauth_states()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from vault.secrets s
  using vault.decrypted_secrets d
  where d.id = s.id and s.name like 'oauth_state:%'
    and (d.decrypted_secret::jsonb ->> 'expires_at')::timestamptz < now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create function private.require_owner(p_workspace_id uuid)
returns void
language sql
stable
set search_path = ''
begin atomic
  select private.require_role(p_workspace_id, array['owner']);
end;

create function api_v1.store_secret(p_kind text, p_key text, p_value text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
begin
  perform private.require_owner(v_workspace_id);
  if not coalesce(p_kind in ('webhook', 'profile'), false) then
    perform private.invalid('invalid_secret_kind', p_kind);
  end if;
  if coalesce(p_key, '') !~ '^[a-z0-9][a-z0-9_-]{0,62}$' then
    perform private.invalid('invalid_secret_key', p_key);
  end if;
  if coalesce(p_value, '') = '' then
    perform private.invalid('secret_value_required');
  end if;
  return private.put_secret(private.secret_name(v_workspace_id, p_kind, p_key), p_value);
end;
$$;

create function api_v1.rotate_ingest_key()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_key text := private.new_token();
begin
  perform private.require_owner(v_workspace_id);
  update core.workspaces
  set settings = settings || jsonb_build_object('ingest_key_hash', private.hash_token(v_key))
  where id = v_workspace_id;
  return v_key;
end;
$$;

create function private.ingest_source()
returns text
language sql
immutable
set search_path = ''
as $$ select 'website form' $$;

create function private.ingest_per_minute(p_settings jsonb)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when p_settings ->> 'ingest_per_minute' ~ '^[1-9][0-9]{0,4}$'
    then (p_settings ->> 'ingest_per_minute')::integer else 30 end
$$;

create function private.ingest_campaign(p_workspace_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select c.id from core.workspaces w
  join core.campaigns c on c.workspace_id = w.id
  where w.id = p_workspace_id
    and w.settings ->> 'ingest_campaign_id' ~ '^[0-9a-f-]{36}$'
    and c.id = (w.settings ->> 'ingest_campaign_id')::uuid
    and c.status = 'active' and c.archived_at is null
$$;

create function private.ingest_workspace(p_key text)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_workspace_id uuid;
begin
  select w.id into v_workspace_id from core.workspaces w
  where coalesce(p_key, '') <> '' and w.settings ->> 'ingest_key_hash' = private.hash_token(p_key);
  if v_workspace_id is null then
    perform private.forbidden('invalid_ingest_key');
  end if;
  return v_workspace_id;
end;
$$;

create function private.record_ingest_submission(p_workspace_id uuid, p_payload jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('ingest:' || p_workspace_id, 0));
  if (
    select count(*) from core.ingest_submissions s
    where s.workspace_id = p_workspace_id and s.created_at > now() - interval '1 minute'
  ) >= private.ingest_per_minute((select settings from core.workspaces where id = p_workspace_id)) then
    perform private.raise_error('rate_limited', '54000');
  end if;
  insert into core.ingest_submissions (workspace_id, payload) values (p_workspace_id, p_payload) returning id into v_id;
  return v_id;
end;
$$;

create function private.fill_gaps(p_workspace_id uuid, p_entity text, p_id uuid, p_values jsonb, p_source text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_current jsonb := private.projected_values(p_workspace_id, p_entity, p_id);
begin
  perform private.write_fields(
    p_workspace_id, p_entity, p_id,
    coalesce((
      select jsonb_object_agg(key, value) from jsonb_each(jsonb_strip_nulls(p_values))
      where nullif(v_current -> key, 'null'::jsonb) is null
    ), '{}'),
    p_source
  );
end;
$$;

create function private.ingest_max_message_length()
returns integer
language sql
immutable
set search_path = ''
as $$ select 5000 $$;

create function private.ingest_fields(p_payload jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
begin
  if length(p_payload ->> 'message') > private.ingest_max_message_length() then
    perform private.invalid('message_too_long');
  end if;
  return jsonb_strip_nulls(jsonb_build_object(
    'company', jsonb_strip_nulls(jsonb_build_object('name', p_payload #>> '{company,name}', 'website', p_payload #>> '{company,website}')),
    'contact', jsonb_strip_nulls(jsonb_build_object(
      'email', p_payload #>> '{contact,email}',
      'full_name', p_payload #>> '{contact,full_name}',
      'phone_e164', p_payload #>> '{contact,phone_e164}'
    )),
    'message', nullif(btrim(p_payload ->> 'message'), '')
  ));
end;
$$;

create function private.ingest_company(p_workspace_id uuid, p_company jsonb, p_contact core.contacts, out company_id uuid, out created boolean)
language plpgsql
set search_path = ''
as $$
declare
  v_presences jsonb := case when p_company ->> 'website' is null then '[]'::jsonb
    else jsonb_build_array(jsonb_build_object('kind', 'domain', 'url', p_company ->> 'website')) end;
  v_company_id uuid := coalesce(
    private.find_company(p_workspace_id, null, null, null, v_presences),
    case when p_company ->> 'website' is null then p_contact.company_id end
  );
begin
  created := v_company_id is null;
  if created then
    company_id := private.upsert_company(
      p_workspace_id,
      jsonb_strip_nulls(jsonb_build_object('name', p_company ->> 'name', 'source', private.ingest_source())),
      v_presences, 'form'
    );
    return;
  end if;
  perform private.fill_gaps(p_workspace_id, 'company', v_company_id, jsonb_build_object('name', p_company ->> 'name'), 'form');
  company_id := v_company_id;
end;
$$;

create function api_v1.ingest_lead(p_key text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.ingest_workspace(p_key);
  v_fields jsonb := private.ingest_fields(private.require_object(p_payload));
  v_contact_values jsonb := coalesce(v_fields -> 'contact', '{}');
  v_submission_id uuid;
  v_company record;
  v_contact core.contacts;
  v_enrollment_id uuid;
  v_campaign_id uuid := private.ingest_campaign(v_workspace_id);
begin
  if private.is_email(v_contact_values ->> 'email') is not true then
    perform private.invalid('contact_email_required');
  end if;
  v_submission_id := private.record_ingest_submission(v_workspace_id, v_fields);
  v_contact := private.contact_by_email(v_workspace_id, v_contact_values ->> 'email');
  v_company := private.ingest_company(v_workspace_id, coalesce(v_fields -> 'company', '{}'), v_contact);
  v_contact := private.find_or_create_contact(
    v_workspace_id, v_contact_values ->> 'email', v_company.company_id,
    case when v_contact_values ? 'full_name' then 'person' else 'generic' end, private.ingest_source()
  );
  perform private.fill_gaps(v_workspace_id, 'contact', v_contact.id, v_contact_values, 'form');
  if v_company.created then
    perform private.adopt_primary_contact(v_workspace_id, v_company.company_id, v_contact.id);
  end if;
  if v_campaign_id is not null then
    v_enrollment_id := (select e from private.enroll(v_workspace_id, v_campaign_id, array[v_company.company_id], null, private.ingest_source()) e limit 1);
  end if;
  if v_fields ? 'message' then
    perform private.record_activity(
      v_workspace_id, 'note',
      jsonb_strip_nulls(jsonb_build_object(
        'company_id', v_company.company_id,
        'contact_id', case when v_contact.company_id = v_company.company_id then v_contact.id end
      )),
      jsonb_build_object('text', v_fields ->> 'message', 'source', private.ingest_source())
    );
  end if;
  update core.ingest_submissions
  set result = jsonb_build_object('company_id', v_company.company_id, 'contact_id', v_contact.id, 'enrollment_id', v_enrollment_id)
  where id = v_submission_id;
  return jsonb_build_object('ok', true);
end;
$$;


create function api_v1.start_mailbox_connect(p_mail_account_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_state text := private.new_token();
begin
  perform private.require_owner(v_workspace_id);
  perform private.require_row(v_workspace_id, 'mail_accounts', p_mail_account_id, 'mail_account_not_found');
  perform private.purge_expired_oauth_states();
  perform private.put_secret(
    private.oauth_state_secret(v_state),
    jsonb_build_object('workspace_id', v_workspace_id, 'mail_account_id', p_mail_account_id, 'expires_at', now() + private.oauth_state_ttl())::text
  );
  return v_state;
end;
$$;

create function private.oauth_state_ttl()
returns interval
language sql
immutable
set search_path = ''
as $$ select interval '15 minutes' $$;

create function api_v1.check_oauth_state(p_state text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select (d.decrypted_secret::jsonb ->> 'expires_at')::timestamptz > now()
    from vault.decrypted_secrets d where d.name = private.oauth_state_secret(p_state)
  ), false)
$$;

create function api_v1.store_mailbox_token(p_state text, p_token jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pending jsonb := private.take_secret(private.oauth_state_secret(p_state))::jsonb;
  v_workspace_id uuid := (v_pending ->> 'workspace_id')::uuid;
  v_account_id uuid := (v_pending ->> 'mail_account_id')::uuid;
begin
  if v_pending is null or (v_pending ->> 'expires_at')::timestamptz < now() then
    perform private.forbidden('invalid_oauth_state');
  end if;
  if jsonb_typeof(p_token -> 'refresh_token') is distinct from 'string' then
    perform private.invalid('refresh_token_required');
  end if;
  update core.mail_accounts
  set secret_ref = private.put_secret(private.secret_name(v_workspace_id, 'mailbox', v_account_id::text), p_token::text)
  where workspace_id = v_workspace_id and id = v_account_id;
  if not found then
    perform private.not_found('mail_account_not_found');
  end if;
  return v_account_id;
end;
$$;

create function private.workspace_secret_refs(p_workspace_id uuid)
returns setof text
language sql
stable
set search_path = ''
as $$
  select secret_ref from core.mail_accounts where workspace_id = p_workspace_id and secret_ref is not null
  union
  select secret_ref from core.webhooks where workspace_id = p_workspace_id and secret_ref is not null
  union
  select value from core.scrape_profiles, jsonb_each_text(secret_refs) where workspace_id = p_workspace_id
$$;

create function api_v1.read_secret(p_ref text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.worker_workspace();
begin
  if not starts_with(coalesce(p_ref, ''), v_workspace_id || ':')
     or not exists (select 1 from private.workspace_secret_refs(v_workspace_id) r where r = p_ref) then
    perform private.forbidden('secret_not_available');
  end if;
  return (select decrypted_secret from vault.decrypted_secrets where name = p_ref);
end;
$$;

