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

create function private.put_secret(p_name text, p_value text, p_description text default '')
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid := (select id from vault.secrets where name = p_name);
begin
  if v_id is null then
    perform vault.create_secret(p_value, p_name, p_description);
  else
    perform vault.update_secret(v_id, p_value, p_name, p_description);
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

create function private.require_owner(p_workspace_id uuid)
returns void
language sql
stable
set search_path = ''
begin atomic
  select private.require_role(p_workspace_id, array['owner']);
end;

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
  where p_key is not null and w.settings ->> 'ingest_key_hash' = private.hash_token(p_key);
  if v_workspace_id is null then
    perform private.forbidden('invalid_ingest_key');
  end if;
  return v_workspace_id;
end;
$$;

create function private.require_ingest_rate(p_workspace_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_limit integer := coalesce((select (settings ->> 'ingest_per_minute')::integer from core.workspaces where id = p_workspace_id), 30);
begin
  if (
    select count(*) from core.activities a
    where a.workspace_id = p_workspace_id and a.type = 'company.created' and a.payload ->> 'source' = 'website form'
      and a.created_at > now() - interval '1 minute'
  ) >= v_limit then
    perform private.raise_error('rate_limited', '54000');
  end if;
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
  v_payload jsonb := private.require_object(p_payload);
  v_company jsonb := coalesce(v_payload -> 'company', '{}');
  v_contact jsonb := coalesce(v_payload -> 'contact', '{}');
  v_campaign_id uuid := coalesce(
    (v_payload ->> 'campaign_id')::uuid,
    (select (settings ->> 'ingest_campaign_id')::uuid from core.workspaces where id = v_workspace_id)
  );
  v_company_id uuid;
  v_contact_id uuid;
  v_enrollment_id uuid;
begin
  perform private.require_ingest_rate(v_workspace_id);
  if private.is_email(v_contact ->> 'email') is not true then
    perform private.invalid('contact_email_required');
  end if;
  v_company_id := private.upsert_company(
    v_workspace_id,
    (v_company - 'website') || jsonb_build_object('source', 'website form'),
    case when v_company ->> 'website' is null then '[]'::jsonb
         else jsonb_build_array(jsonb_build_object('kind', 'domain', 'url', v_company ->> 'website')) end,
    'manual'
  );
  v_contact_id := (private.contact_by_email(v_workspace_id, v_contact ->> 'email')).id;
  if v_contact_id is null then
    insert into core.contacts (workspace_id, company_id, kind, source)
    values (v_workspace_id, v_company_id, case when v_contact ? 'full_name' then 'person' else 'generic' end, 'form')
    returning id into v_contact_id;
  end if;
  perform private.write_fields(v_workspace_id, 'contact', v_contact_id, v_contact, 'manual');
  update core.companies set primary_contact_id = coalesce(primary_contact_id, v_contact_id)
  where workspace_id = v_workspace_id and id = v_company_id
    and exists (select 1 from core.contacts c where c.id = v_contact_id and c.company_id = v_company_id);
  if v_campaign_id is not null then
    v_enrollment_id := (select e from private.enroll(v_workspace_id, v_campaign_id, array[v_company_id], null, 'website form') e limit 1);
  end if;
  if coalesce(btrim(v_payload ->> 'message'), '') <> '' then
    perform private.record_activity(v_workspace_id, 'note', jsonb_build_object('company_id', v_company_id, 'contact_id', v_contact_id),
      jsonb_build_object('text', v_payload ->> 'message', 'source', 'website form'));
  end if;
  return jsonb_build_object('company_id', v_company_id, 'contact_id', v_contact_id, 'enrollment_id', v_enrollment_id);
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
  perform private.put_secret(
    'oauth_state:' || private.hash_token(v_state),
    jsonb_build_object('workspace_id', v_workspace_id, 'mail_account_id', p_mail_account_id, 'expires_at', now() + interval '15 minutes')::text
  );
  return v_state;
end;
$$;

create function api_v1.store_mailbox_token(p_state text, p_token jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pending jsonb := private.take_secret('oauth_state:' || private.hash_token(coalesce(p_state, '')))::jsonb;
  v_account_id uuid := (v_pending ->> 'mail_account_id')::uuid;
  v_ref text;
begin
  if v_pending is null or (v_pending ->> 'expires_at')::timestamptz < now() then
    perform private.forbidden('invalid_oauth_state');
  end if;
  if jsonb_typeof(p_token -> 'refresh_token') is distinct from 'string' then
    perform private.invalid('refresh_token_required');
  end if;
  v_ref := private.put_secret('mailbox_token:' || v_account_id, p_token::text);
  update core.mail_accounts set secret_ref = v_ref
  where workspace_id = (v_pending ->> 'workspace_id')::uuid and id = v_account_id;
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
  if not exists (select 1 from private.workspace_secret_refs(v_workspace_id) r where r = p_ref) then
    perform private.forbidden('secret_not_available');
  end if;
  return (select decrypted_secret from vault.decrypted_secrets where name = p_ref);
end;
$$;

grant execute on function
  api_v1.rotate_ingest_key(),
  api_v1.start_mailbox_connect(uuid),
  api_v1.read_secret(text)
to authenticated;

revoke execute on function api_v1.ingest_lead(text, jsonb), api_v1.store_mailbox_token(text, jsonb) from authenticated;
grant execute on function api_v1.ingest_lead(text, jsonb), api_v1.store_mailbox_token(text, jsonb) to service_role;
