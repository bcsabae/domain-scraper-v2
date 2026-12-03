create function private.actor_kind()
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when (select auth.uid()) is null then 'system'
    when exists (
      select 1 from core.members m
      where m.user_id = (select auth.uid()) and m.role = any (private.worker_roles()) and m.deactivated_at is null
    ) then 'enricher'
    else 'user'
  end
$$;

create function private.record_activity(
  p_workspace_id uuid,
  p_type text,
  p_subject jsonb,
  p_payload jsonb default '{}'
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into core.activities (workspace_id, company_id, contact_id, enrollment_id, deal_id, type, payload, actor_kind, actor_user_id)
  values (
    p_workspace_id,
    private.subject_id(p_subject, 'company'),
    private.subject_id(p_subject, 'contact'),
    private.subject_id(p_subject, 'enrollment'),
    private.subject_id(p_subject, 'deal'),
    p_type,
    coalesce(p_payload, '{}'),
    private.actor_kind(),
    (select auth.uid())
  )
  returning id into v_id;
  return v_id;
end;
$$;

create function private.require_subject_object(p_workspace_id uuid, p_subject jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_key text;
  v_count integer := 0;
begin
  if jsonb_typeof(p_subject) is distinct from 'object' then
    perform private.invalid('subject_must_be_object');
  end if;
  for v_key in select key from jsonb_object_keys(p_subject) key loop
    perform private.require_subject(
      p_workspace_id,
      coalesce((select e.entity from private.entities() e where e.subject_column = v_key), v_key),
      (p_subject ->> v_key)::uuid
    );
    v_count := v_count + 1;
  end loop;
  if v_count = 0 then
    perform private.invalid('subject_required');
  end if;
  return p_subject;
end;
$$;

create function private.enqueue_job(
  p_workspace_id uuid,
  p_kind text,
  p_idempotency_key text,
  p_payload jsonb default '{}',
  p_company_id uuid default null,
  p_presence_id uuid default null,
  p_enricher_id uuid default null,
  p_scrape_profile_id uuid default null,
  p_run_after timestamptz default now(),
  p_priority integer default 0
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into core.jobs (
    workspace_id, kind, idempotency_key, payload, company_id, presence_id, enricher_id, scrape_profile_id, run_after, priority
  )
  values (
    p_workspace_id, p_kind, p_idempotency_key, coalesce(p_payload, '{}'), p_company_id, p_presence_id, p_enricher_id,
    p_scrape_profile_id, coalesce(p_run_after, now()), p_priority
  )
  on conflict (workspace_id, idempotency_key) where status in ('queued', 'running') do nothing
  returning id into v_id;
  return v_id;
end;
$$;

create function private.condition_ops()
returns text[]
language sql
immutable
set search_path = ''
as $$ select array['eq', 'neq', 'in', 'exists', 'missing', 'gt', 'gte', 'lt', 'lte', 'contains'] $$;

create function private.require_condition(p_condition jsonb)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_item jsonb;
begin
  if p_condition is null or p_condition = '{}'::jsonb then
    return;
  end if;
  if jsonb_typeof(p_condition) <> 'object' then
    perform private.invalid('invalid_condition');
  elsif p_condition ? 'all' or p_condition ? 'any' then
    if jsonb_typeof(coalesce(p_condition -> 'all', p_condition -> 'any')) <> 'array' then
      perform private.invalid('invalid_condition');
    end if;
    for v_item in select jsonb_array_elements(coalesce(p_condition -> 'all', p_condition -> 'any')) loop
      perform private.require_condition(v_item);
    end loop;
  elsif p_condition ? 'not' then
    perform private.require_condition(p_condition -> 'not');
  elsif jsonb_typeof(p_condition -> 'field') <> 'string'
     or not coalesce(p_condition ->> 'op' = any (private.condition_ops()), false)
     or (p_condition ->> 'op' = 'in' and jsonb_typeof(p_condition -> 'value') is distinct from 'array') then
    perform private.invalid('invalid_condition', p_condition::text);
  end if;
end;
$$;

create function private.matches_condition(p_condition jsonb, p_data jsonb)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_actual jsonb;
  v_expected jsonb := p_condition -> 'value';
begin
  if p_condition is null or p_condition = '{}'::jsonb then
    return true;
  end if;
  if p_condition ? 'all' then
    return (select coalesce(bool_and(private.matches_condition(c, p_data)), true) from jsonb_array_elements(p_condition -> 'all') c);
  end if;
  if p_condition ? 'any' then
    return (select coalesce(bool_or(private.matches_condition(c, p_data)), false) from jsonb_array_elements(p_condition -> 'any') c);
  end if;
  if p_condition ? 'not' then
    return not private.matches_condition(p_condition -> 'not', p_data);
  end if;
  v_actual := nullif(p_data -> (p_condition ->> 'field'), 'null'::jsonb);
  return coalesce(case p_condition ->> 'op'
    when 'exists' then v_actual is not null
    when 'missing' then v_actual is null
    when 'eq' then v_actual = v_expected
    when 'neq' then v_actual is distinct from v_expected
    when 'in' then v_expected @> jsonb_build_array(v_actual)
    when 'contains' then v_actual @> v_expected or (jsonb_typeof(v_actual) = 'string' and strpos(lower(v_actual #>> '{}'), lower(v_expected #>> '{}')) > 0)
    when 'gt' then jsonb_typeof(v_actual) = jsonb_typeof(v_expected) and v_actual > v_expected
    when 'gte' then jsonb_typeof(v_actual) = jsonb_typeof(v_expected) and v_actual >= v_expected
    when 'lt' then jsonb_typeof(v_actual) = jsonb_typeof(v_expected) and v_actual < v_expected
    when 'lte' then jsonb_typeof(v_actual) = jsonb_typeof(v_expected) and v_actual <= v_expected
  end, false);
end;
$$;

create function private.company_data(p_workspace_id uuid, p_company_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select c.attributes || jsonb_strip_nulls(jsonb_build_object(
    'name', c.name, 'legal_name', c.legal_name, 'country', c.country, 'tax_no', c.tax_no,
    'reg_no', c.reg_no, 'phone', c.phone, 'address', c.address, 'source', c.source
  ))
  from core.companies c
  where c.workspace_id = p_workspace_id and c.id = p_company_id
$$;

create function private.contact_data(p_workspace_id uuid, p_contact_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select c.attributes || jsonb_strip_nulls(jsonb_build_object(
    'full_name', c.full_name, 'email', c.email, 'phone_e164', c.phone_e164, 'role', c.role
  ))
  from core.contacts c
  where c.workspace_id = p_workspace_id and c.id = p_contact_id
$$;

create function private.normalize_domain(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(
    regexp_replace(
      regexp_replace(lower(btrim(p_value)), '^[a-z][a-z0-9+.-]*://', ''),
      '^www\.|[:/?#].*$', '', 'g'
    ),
    ''
  )
$$;

create function private.normalize_presence(p_kind text, p_url text, p_identifier text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_identifier text;
begin
  if p_kind = 'domain' then
    v_identifier := private.normalize_domain(coalesce(p_identifier, p_url));
    if not coalesce(private.is_domain(v_identifier), false) then
      perform private.invalid('invalid_domain', coalesce(p_identifier, p_url));
    end if;
  elsif p_identifier is not null then
    v_identifier := btrim(p_identifier);
  else
    v_identifier := regexp_replace(
      regexp_replace(btrim(coalesce(p_url, '')), '^[a-zA-Z][a-zA-Z0-9+.-]*://(www\.)?', ''),
      '[?#].*$|/+$', '', 'g'
    );
  end if;
  if coalesce(v_identifier, '') = '' then
    perform private.invalid('presence_identifier_required');
  end if;
  return v_identifier;
end;
$$;

create function private.placeholders(p_text text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct m[1]), '{}')
  from regexp_matches(coalesce(p_text, ''), '\{\{\s*([a-z][a-z0-9_]*)\s*\}\}', 'g') m
$$;

create function private.missing_placeholders(p_texts text[], p_data jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct k order by k), '{}')
  from unnest(p_texts) t, unnest(private.placeholders(t)) k
  where coalesce(btrim(p_data ->> k), '') = ''
$$;

create function private.fill_placeholders(p_text text, p_data jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_key text;
  v_result text := p_text;
begin
  foreach v_key in array private.placeholders(p_text) loop
    v_result := regexp_replace(v_result, '\{\{\s*' || v_key || '\s*\}\}', replace(p_data ->> v_key, '\', '\\'), 'g');
  end loop;
  return v_result;
end;
$$;

create function private.first_stage(p_workspace_id uuid, p_pipeline_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select s.id from core.stages s
  where s.workspace_id = p_workspace_id and s.pipeline_id = p_pipeline_id and s.kind = 'open'
  order by s.position
  limit 1
$$;

create function private.stage_by_key(p_workspace_id uuid, p_pipeline_id uuid, p_key text)
returns core.stages
language plpgsql
stable
set search_path = ''
as $$
declare
  v_stage core.stages;
begin
  select * into v_stage from core.stages s
  where s.workspace_id = p_workspace_id and s.pipeline_id = p_pipeline_id and s.key = p_key;
  if v_stage.id is null then
    perform private.not_found('stage_not_found');
  end if;
  return v_stage;
end;
$$;

create function private.require_row(p_workspace_id uuid, p_table text, p_id uuid, p_code text)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_exists boolean;
begin
  execute format('select exists (select 1 from core.%I where workspace_id = $1 and id = $2)', p_table)
    into v_exists using p_workspace_id, p_id;
  if not v_exists then
    perform private.not_found(p_code);
  end if;
end;
$$;

create function private.require_object(p_values jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(p_values) is distinct from 'object' then
    perform private.invalid('values_must_be_object');
  end if;
  return p_values;
end;
$$;

create function private.require_array(p_values jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(p_values) is distinct from 'array' then
    perform private.invalid('values_must_be_array');
  end if;
  return p_values;
end;
$$;

create function private.job_key(p_kind text, variadic p_parts text[])
returns text
language sql
immutable
set search_path = ''
as $$ select p_kind || ':' || array_to_string(p_parts, ':') $$;

create function private.enrollment_subject(p_enrollment core.enrollments)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'enrollment_id', p_enrollment.id, 'company_id', p_enrollment.company_id, 'contact_id', p_enrollment.contact_id
  ))
$$;

create function private.message_subject(p_message core.messages)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'enrollment_id', p_message.enrollment_id, 'company_id', p_message.company_id, 'contact_id', p_message.contact_id
  ))
$$;

create function private.subject_id(p_subject jsonb, p_entity text)
returns uuid
language sql
stable
set search_path = ''
as $$ select (p_subject ->> private.subject_column(p_entity))::uuid $$;

create function private.domain_covers(p_suppressed text, p_domain text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select p_domain = p_suppressed or p_domain like '%.' || p_suppressed $$;

create function private.is_suppressed(p_workspace_id uuid, p_email text, p_phone text default null, p_company_id uuid default null)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from core.suppressions s
    where s.workspace_id = p_workspace_id
      and (
        (s.kind = 'email' and s.value = lower(p_email))
        or (s.kind = 'domain' and private.domain_covers(s.value, lower(split_part(p_email, '@', 2))))
        or (s.kind = 'domain' and exists (
          select 1 from core.presences p
          where p.workspace_id = p_workspace_id and p.company_id = p_company_id and p.kind = 'domain'
            and private.domain_covers(s.value, p.identifier_norm)
        ))
        or (s.kind = 'phone' and s.value = p_phone)
      )
  )
$$;

create function private.require_contactable(p_workspace_id uuid, p_email text, p_phone text, p_company_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_email is null then
    perform private.invalid('no_recipient');
  end if;
  if private.is_suppressed(p_workspace_id, p_email, p_phone, p_company_id) then
    perform private.invalid('recipient_suppressed');
  end if;
end;
$$;

create function private.primary_domain(p_workspace_id uuid, p_company_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select p.identifier_norm from core.presences p
  where p.workspace_id = p_workspace_id and p.company_id = p_company_id and p.kind = 'domain'
  order by p.created_at, p.id
  limit 1
$$;
