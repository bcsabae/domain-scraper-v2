create extension if not exists citext with schema extensions;
create extension if not exists moddatetime with schema extensions;
create extension if not exists pg_jsonschema with schema extensions;
create extension if not exists pg_cron;
create extension if not exists supabase_vault with schema vault;

create schema core;
create schema private;
create schema api_v1;

revoke all on schema core, private, api_v1 from public;
grant usage on schema core, private to authenticated;
grant usage on schema api_v1 to authenticated, service_role;

alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema core, private, api_v1
  revoke execute on functions from anon, authenticated, service_role;
alter default privileges for role postgres in schema core, api_v1
  revoke all on tables from anon, authenticated, service_role;

create function private.raise_error(p_code text, p_errcode text, p_detail text default null)
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception using message = p_code, errcode = p_errcode, detail = coalesce(p_detail, '');
end;
$$;

create function private.not_found(p_code text)
returns void
language sql
set search_path = ''
begin atomic
  select private.raise_error(p_code, 'P0002');
end;

create function private.forbidden(p_code text default 'forbidden')
returns void
language sql
set search_path = ''
begin atomic
  select private.raise_error(p_code, '42501');
end;

create function private.invalid(p_code text, p_detail text default null)
returns void
language sql
set search_path = ''
begin atomic
  select private.raise_error(p_code, '22023', p_detail);
end;

create function private.enable_workspace_rls(p_table regclass, p_key text default 'workspace_id')
returns void
language plpgsql
set search_path = ''
as $$
begin
  execute format('alter table %s enable row level security', p_table);
  execute format(
    'create policy workspace_read on %s for select to authenticated using (%I in (select private.readable_workspaces()))',
    p_table, p_key
  );
  execute format('grant select on %s to authenticated', p_table);
end;
$$;

create domain core.field_key as text check (value ~ '^[a-z][a-z0-9_]{0,62}$');
create domain core.country_code as text check (value ~ '^[A-Z]{2}$');

create function private.track_updated_at(p_table regclass)
returns void
language plpgsql
set search_path = ''
as $$
begin
  execute format(
    'create trigger set_updated_at before update on %s for each row execute function extensions.moddatetime(updated_at)',
    p_table
  );
end;
$$;

create function private.setup_tenant_tables(p_tables regclass[])
returns void
language sql
set search_path = ''
begin atomic
  select private.enable_workspace_rls(t), private.track_updated_at(t) from unnest(p_tables) t;
end;
