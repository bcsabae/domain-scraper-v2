create table core.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  settings jsonb not null default '{}' check (jsonb_typeof(settings) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table core.members (
  workspace_id uuid not null references core.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete restrict,
  role text not null check (role in ('owner', 'member', 'integration', 'worker')),
  deactivated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create index members_user_idx on core.members (user_id) where deactivated_at is null;

create function private.my_workspaces()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.workspace_id
  from core.members m
  where m.user_id = (select auth.uid())
    and m.deactivated_at is null
$$;

create function private.readable_workspaces()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.workspace_id
  from core.members m
  where m.user_id = (select auth.uid())
    and m.deactivated_at is null
    and m.role <> 'worker'
$$;

create function private.my_role(p_workspace_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from core.members m
  where m.workspace_id = p_workspace_id
    and m.user_id = (select auth.uid())
    and m.deactivated_at is null
$$;

create function private.requested_workspace_id()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_header text := nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-workspace-id';
begin
  return v_header::uuid;
exception
  when invalid_text_representation then
    perform private.invalid('invalid_workspace_header');
end;
$$;

create function private.current_workspace_id()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_workspaces uuid[] := array(select private.my_workspaces());
  v_candidate uuid := private.requested_workspace_id();
begin
  if v_candidate is null and cardinality(v_workspaces) > 1 then
    perform private.invalid('workspace_ambiguous');
  end if;
  v_candidate := coalesce(v_candidate, v_workspaces[1]);
  if v_candidate is null or not v_candidate = any (v_workspaces) then
    perform private.forbidden('not_a_member');
  end if;
  return v_candidate;
end;
$$;

create function private.person_roles()
returns text[]
language sql
immutable
set search_path = ''
as $$ select array['owner', 'member'] $$;

create function private.client_roles()
returns text[]
language sql
immutable
set search_path = ''
as $$ select private.person_roles() || 'integration'::text $$;

create function private.worker_roles()
returns text[]
language sql
immutable
set search_path = ''
as $$ select array['worker'] $$;

create function private.require_role(p_workspace_id uuid, p_roles text[])
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_workspace_id is null or coalesce(private.my_role(p_workspace_id) = any (p_roles), false) is false then
    perform private.forbidden();
  end if;
end;
$$;

create function private.workspace_for(p_roles text[])
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.current_workspace_id();
begin
  perform private.require_role(v_workspace_id, p_roles);
  return v_workspace_id;
end;
$$;

create function private.user_workspace()
returns uuid
language sql
stable
set search_path = ''
begin atomic
  select private.workspace_for(private.client_roles());
end;

create function private.worker_workspace()
returns uuid
language sql
stable
set search_path = ''
begin atomic
  select private.workspace_for(private.worker_roles());
end;

select private.enable_workspace_rls('core.workspaces', 'id');
select private.track_updated_at('core.workspaces');
select private.enable_workspace_rls('core.members');
select private.track_updated_at('core.members');

grant execute on function private.readable_workspaces() to authenticated;
