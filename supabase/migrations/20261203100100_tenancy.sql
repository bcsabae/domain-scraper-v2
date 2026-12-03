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
  if v_header is null then
    return null;
  end if;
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
security definer
set search_path = ''
as $$
declare
  v_requested uuid := private.requested_workspace_id();
  v_workspaces uuid[];
begin
  select array_agg(w) into v_workspaces from private.my_workspaces() w;
  if v_requested is not null then
    if v_workspaces is null or not v_requested = any (v_workspaces) then
      perform private.forbidden('not_a_member');
    end if;
    return v_requested;
  end if;
  if coalesce(cardinality(v_workspaces), 0) = 0 then
    perform private.forbidden('not_a_member');
  end if;
  if cardinality(v_workspaces) > 1 then
    perform private.invalid('workspace_ambiguous');
  end if;
  return v_workspaces[1];
end;
$$;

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

create function private.user_roles()
returns text[]
language sql
immutable
set search_path = ''
as $$ select array['owner', 'member', 'integration'] $$;

create function private.require_user(p_workspace_id uuid)
returns void
language sql
stable
set search_path = ''
begin atomic
  select private.require_role(p_workspace_id, private.user_roles());
end;

create function private.require_worker(p_workspace_id uuid)
returns void
language sql
stable
set search_path = ''
begin atomic
  select private.require_role(p_workspace_id, array['worker']);
end;

create function private.user_workspace()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.current_workspace_id();
begin
  perform private.require_user(v_workspace_id);
  return v_workspace_id;
end;
$$;

create function private.worker_workspace()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.current_workspace_id();
begin
  perform private.require_worker(v_workspace_id);
  return v_workspace_id;
end;
$$;

create function private.setup_tenant_table(p_table regclass)
returns void
language plpgsql
set search_path = ''
as $$
begin
  execute format('alter table %s enable row level security', p_table);
  execute format(
    'create policy workspace_read on %s for select to authenticated using (workspace_id in (select private.my_workspaces()))',
    p_table
  );
  execute format(
    'create trigger set_updated_at before update on %s for each row execute function extensions.moddatetime(updated_at)',
    p_table
  );
  execute format('grant select on %s to authenticated', p_table);
end;
$$;

alter table core.workspaces enable row level security;
create policy workspace_read on core.workspaces for select to authenticated
  using (id in (select private.my_workspaces()));
create trigger set_updated_at before update on core.workspaces
  for each row execute function extensions.moddatetime(updated_at);
grant select on core.workspaces to authenticated;

select private.setup_tenant_table('core.members');

grant execute on function
  private.my_workspaces(),
  private.my_role(uuid)
to authenticated;
