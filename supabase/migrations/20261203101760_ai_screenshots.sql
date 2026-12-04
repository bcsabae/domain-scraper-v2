create or replace function private.latest_crawl_run(p_workspace_id uuid, p_company_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id, 'raw_path', r.raw_path, 'extracts', r.extracts, 'finished_at', r.finished_at, 'screenshots', r.screenshots
  )
  from core.crawl_runs r
  join core.presences p on p.workspace_id = r.workspace_id and p.id = r.presence_id
  where r.workspace_id = p_workspace_id and p.company_id = p_company_id and r.status = 'done'
  order by r.finished_at desc
  limit 1
$$;
