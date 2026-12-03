create function private.crawl_bucket()
returns text
language sql
immutable
set search_path = ''
as $$ select 'crawls' $$;

create function private.crawl_file_size_limit()
returns bigint
language sql
immutable
set search_path = ''
as $$ select 50 * 1024 * 1024 $$;

create function private.crawl_raw_file()
returns text
language sql
immutable
set search_path = ''
as $$ select 'pages.jsonl.gz' $$;

create function private.crawl_screenshot_file(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$ select case when p_kind ~ '^[A-Za-z0-9_-]+$' then p_kind || '.jpg' end $$;

create function private.storage_path_uuid(p_name text, p_position integer)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when pg_catalog.pg_input_is_valid(split_part(p_name, '/', p_position), 'uuid')
    then split_part(p_name, '/', p_position)::uuid end
$$;

create function private.worker_workspaces()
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
    and m.role = any (private.worker_roles())
$$;

create function private.can_read_crawl_object(p_bucket_id text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_bucket_id = private.crawl_bucket()
    and private.storage_path_uuid(p_name, 1) in (
      select private.readable_workspaces() union all select private.worker_workspaces()
    )
$$;

create function private.is_crawl_file(p_file text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select p_file = private.crawl_raw_file() or p_file = private.crawl_screenshot_file(regexp_replace(p_file, '\.jpg$', '')) $$;

create function private.crawl_object_name(p_workspace_id uuid, p_job_id uuid, p_file text)
returns text
language sql
immutable
set search_path = ''
as $$ select p_workspace_id || '/' || p_job_id || '/' || p_file $$;

create function private.can_write_crawl_object(p_bucket_id text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_bucket_id = private.crawl_bucket()
    and private.is_crawl_file(split_part(p_name, '/', 3))
    and exists (
      select 1 from core.jobs j
      where j.workspace_id in (select private.worker_workspaces())
        and j.kind = 'crawl'
        and j.status = 'running'
        and p_name = private.crawl_object_name(j.workspace_id, j.id, split_part(p_name, '/', 3))
    )
$$;

grant execute on function
  private.can_read_crawl_object(text, text),
  private.can_write_crawl_object(text, text)
to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (private.crawl_bucket(), private.crawl_bucket(), false, private.crawl_file_size_limit(), array['application/gzip', 'image/jpeg']);

create policy crawl_objects_read on storage.objects
  for select to authenticated
  using (private.can_read_crawl_object(bucket_id, name));

create policy crawl_objects_insert on storage.objects
  for insert to authenticated
  with check (private.can_write_crawl_object(bucket_id, name));

create policy crawl_objects_update on storage.objects
  for update to authenticated
  using (private.can_write_crawl_object(bucket_id, name))
  with check (private.can_write_crawl_object(bucket_id, name));
