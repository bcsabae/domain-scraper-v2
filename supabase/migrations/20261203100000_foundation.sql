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

alter default privileges for role postgres in schema core revoke execute on functions from public;
alter default privileges for role postgres in schema private revoke execute on functions from public;
alter default privileges for role postgres in schema api_v1 revoke execute on functions from public;
alter default privileges for role postgres in schema core revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema api_v1 revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema api_v1 revoke execute on functions from anon, authenticated, service_role;
alter default privileges for role postgres in schema core revoke execute on functions from anon, authenticated, service_role;
alter default privileges for role postgres in schema private revoke execute on functions from anon, authenticated, service_role;

create function private.raise_error(code text, errcode text, detail text default null)
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception using message = code, errcode = errcode, detail = coalesce(detail, '');
end;
$$;

create function private.not_found(what text)
returns void
language sql
set search_path = ''
begin atomic
  select private.raise_error(what || '_not_found', 'P0002');
end;

create function private.forbidden(what text default 'forbidden')
returns void
language sql
set search_path = ''
begin atomic
  select private.raise_error(what, '42501');
end;

create function private.invalid(code text, detail text default null)
returns void
language sql
set search_path = ''
begin atomic
  select private.raise_error(code, '22023', detail);
end;
