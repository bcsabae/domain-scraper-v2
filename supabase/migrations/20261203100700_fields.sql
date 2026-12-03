alter table core.facts add check (jsonb_typeof(value) <> 'null');

create function private.entity_table(p_entity text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_entity
    when 'company' then 'companies'
    when 'contact' then 'contacts'
    when 'enrollment' then 'enrollments'
    when 'deal' then 'deals'
  end
$$;

create function private.core_field_column(p_entity text, p_key text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_entity = 'company' and p_key in ('name', 'legal_name', 'tax_no', 'reg_no', 'phone', 'address') then p_key
    when p_entity = 'contact' and p_key in ('full_name', 'email', 'phone_e164') then p_key
  end
$$;

create function private.require_entity(p_entity text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if private.entity_table(p_entity) is null then
    perform private.invalid('unknown_entity', p_entity);
  end if;
end;
$$;

create function private.require_subject(p_workspace_id uuid, p_entity text, p_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_exists boolean;
  v_merged boolean;
begin
  perform private.require_entity(p_entity);
  if p_entity in ('company', 'contact') then
    execute format('select true, merged_into_id is not null from core.%I where workspace_id = $1 and id = $2', private.entity_table(p_entity))
      into v_exists, v_merged using p_workspace_id, p_id;
  else
    execute format('select true, false from core.%I where workspace_id = $1 and id = $2', private.entity_table(p_entity))
      into v_exists, v_merged using p_workspace_id, p_id;
  end if;
  if v_exists is null then
    perform private.not_found(p_entity || '_not_found');
  end if;
  if v_merged then
    perform private.invalid(p_entity || '_merged');
  end if;
end;
$$;

create function private.field_spec(p_workspace_id uuid, p_entity text, p_subject_id uuid, p_key text, out type text, out options jsonb)
language plpgsql
stable
set search_path = ''
as $$
begin
  if private.core_field_column(p_entity, p_key) is not null then
    type := 'text';
    options := '{}';
    return;
  end if;
  select f.type, f.options into type, options
  from core.field_definitions f
  where f.workspace_id = p_workspace_id
    and f.entity = p_entity
    and f.key = p_key
    and (
      p_entity <> 'enrollment'
      or f.campaign_id is null
      or f.campaign_id = (select e.campaign_id from core.enrollments e where e.workspace_id = p_workspace_id and e.id = p_subject_id)
    );
  if type is null then
    perform private.invalid('unknown_field', p_key);
  end if;
end;
$$;

create function private.field_value_matches(p_type text, p_options jsonb, p_value jsonb)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_value is null or coalesce(case p_type
    when 'text' then jsonb_typeof(p_value) = 'string'
    when 'number' then jsonb_typeof(p_value) = 'number'
    when 'boolean' then jsonb_typeof(p_value) = 'boolean'
    when 'date' then jsonb_typeof(p_value) = 'string'
      and (p_value #>> '{}') ~ '^\d{4}-\d{2}-\d{2}$'
      and pg_input_is_valid(p_value #>> '{}', 'date')
    when 'url' then jsonb_typeof(p_value) = 'string' and (p_value #>> '{}') ~ '^https?://\S+$'
    when 'select' then jsonb_typeof(p_value) = 'string' and p_options -> 'choices' ? (p_value #>> '{}')
  end, false)
$$;

create function private.require_field_value(p_key text, p_type text, p_options jsonb, p_value jsonb)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not private.field_value_matches(p_type, p_options, p_value) then
    perform private.invalid('invalid_field_value', format('%s expects %s', p_key, p_type));
  end if;
end;
$$;

create function private.write_fact(
  p_workspace_id uuid,
  p_entity text,
  p_subject_id uuid,
  p_key text,
  p_value jsonb,
  p_source text,
  p_source_url text default null,
  p_enricher_id uuid default null,
  p_crawl_run_id uuid default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_spec record;
  v_value jsonb := nullif(p_value, 'null'::jsonb);
  v_id uuid;
begin
  if private.source_priority(p_source) is null then
    perform private.invalid('unknown_source', p_source);
  end if;
  v_spec := private.field_spec(p_workspace_id, p_entity, p_subject_id, p_key);
  perform private.require_field_value(p_key, v_spec.type, v_spec.options, v_value);
  insert into core.facts (
    workspace_id, company_id, contact_id, enrollment_id, deal_id,
    field_key, value, source, source_url, enricher_id, crawl_run_id
  )
  values (
    p_workspace_id,
    case p_entity when 'company' then p_subject_id end,
    case p_entity when 'contact' then p_subject_id end,
    case p_entity when 'enrollment' then p_subject_id end,
    case p_entity when 'deal' then p_subject_id end,
    p_key, v_value, p_source, p_source_url, p_enricher_id, p_crawl_run_id
  )
  returning id into v_id;
  return v_id;
end;
$$;

create function private.fact_entity(p_fact core.facts)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_fact.company_id is not null then 'company'
    when p_fact.contact_id is not null then 'contact'
    when p_fact.enrollment_id is not null then 'enrollment'
    else 'deal'
  end
$$;

create function private.project_field(p_workspace_id uuid, p_entity text, p_subject_id uuid, p_key text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_table text := private.entity_table(p_entity);
  v_column text := private.core_field_column(p_entity, p_key);
  v_winner jsonb;
begin
  execute format(
    'select value from core.facts
     where workspace_id = $1 and %I = $2 and field_key = $3 and retracted_at is null
     order by priority desc, observed_at desc, created_at desc, id desc
     limit 1',
    p_entity || '_id'
  ) into v_winner using p_workspace_id, p_subject_id, p_key;

  if v_column is not null then
    execute format('update core.%I set %I = $1 where workspace_id = $2 and id = $3', v_table, v_column)
      using v_winner #>> '{}', p_workspace_id, p_subject_id;
  else
    execute format(
      'update core.%I
       set attributes = case when $1::jsonb is null then attributes - $2 else jsonb_set(attributes, array[$2], $1::jsonb) end
       where workspace_id = $3 and id = $4',
      v_table
    ) using v_winner, p_key, p_workspace_id, p_subject_id;
  end if;
end;
$$;

create function private.project_fact()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_entity text := private.fact_entity(new);
begin
  perform private.project_field(
    new.workspace_id,
    v_entity,
    case v_entity
      when 'company' then new.company_id
      when 'contact' then new.contact_id
      when 'enrollment' then new.enrollment_id
      else new.deal_id
    end,
    new.field_key
  );
  return null;
end;
$$;

create trigger facts_project
  after insert or update of retracted_at, value, source on core.facts
  for each row execute function private.project_fact();

create function private.check_field_definition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.key <> old.key then
    perform private.invalid('field_key_immutable');
  end if;
  if private.core_field_column(new.entity, new.key) is not null then
    perform private.invalid('field_key_reserved', new.key);
  end if;
  if exists (
    select 1 from core.field_definitions f
    where f.workspace_id = new.workspace_id
      and f.entity = new.entity
      and f.key = new.key
      and f.id <> new.id
      and (new.entity <> 'enrollment' or f.campaign_id is null or new.campaign_id is null or f.campaign_id = new.campaign_id)
  ) then
    perform private.invalid('field_key_taken', new.key);
  end if;
  return new;
end;
$$;

create trigger field_definitions_key_rules
  before insert or update of key, entity, campaign_id on core.field_definitions
  for each row execute function private.check_field_definition();

create function api_v1.set_fields(
  p_entity text,
  p_id uuid,
  p_values jsonb,
  p_source text default 'manual',
  p_source_url text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_key text;
  v_value jsonb;
begin
  perform private.require_subject(v_workspace_id, p_entity, p_id);
  if jsonb_typeof(p_values) is distinct from 'object' then
    perform private.invalid('values_must_be_object');
  end if;
  for v_key, v_value in select key, value from jsonb_each(p_values) loop
    perform private.write_fact(v_workspace_id, p_entity, p_id, v_key, v_value, p_source, p_source_url);
  end loop;
end;
$$;

create function api_v1.retract_fact(p_fact_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
begin
  update core.facts
  set retracted_at = now()
  where workspace_id = v_workspace_id and id = p_fact_id and retracted_at is null;
  if not found and not exists (select 1 from core.facts where workspace_id = v_workspace_id and id = p_fact_id) then
    perform private.not_found('fact_not_found');
  end if;
end;
$$;

create function api_v1.define_field(
  p_entity text,
  p_key text,
  p_label text,
  p_type text,
  p_options jsonb default '{}',
  p_campaign_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_id uuid;
begin
  perform private.require_entity(p_entity);
  if p_campaign_id is not null
     and not exists (select 1 from core.campaigns where workspace_id = v_workspace_id and id = p_campaign_id) then
    perform private.not_found('campaign_not_found');
  end if;
  insert into core.field_definitions (workspace_id, campaign_id, entity, key, label, type, options)
  values (v_workspace_id, p_campaign_id, p_entity, p_key, p_label, p_type, coalesce(p_options, '{}'))
  returning id into v_id;
  return v_id;
end;
$$;

grant execute on function
  api_v1.set_fields(text, uuid, jsonb, text, text),
  api_v1.retract_fact(uuid),
  api_v1.define_field(text, text, text, text, jsonb, uuid)
to authenticated;
