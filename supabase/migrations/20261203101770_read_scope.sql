create function private.selected_workspace()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select private.current_workspace_id() $$;

grant execute on function private.selected_workspace() to authenticated;

create function private.restrict_reads_to_selected_workspace(p_table regclass)
returns void
language plpgsql
set search_path = ''
as $$
begin
  execute format(
    'create policy workspace_selected on %s as restrictive for select to authenticated using (workspace_id = (select private.selected_workspace()))',
    p_table
  );
end;
$$;

create or replace function private.enable_workspace_rls(p_table regclass, p_key text default 'workspace_id')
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
  if p_key = 'workspace_id' then
    perform private.restrict_reads_to_selected_workspace(p_table);
  end if;
  execute format('grant select on %s to authenticated', p_table);
end;
$$;

select private.restrict_reads_to_selected_workspace(format('%I.%I', p.schemaname, p.tablename)::regclass)
from pg_policies p
where p.schemaname = 'core' and p.policyname = 'workspace_read' and p.tablename <> 'workspaces';
