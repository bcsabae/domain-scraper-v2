create function private.entity_table(p_entity text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_table text := (select e.table_name from private.entities() e where e.entity = p_entity);
begin
  if v_table is null then
    perform private.invalid('unknown_entity', p_entity);
  end if;
  return v_table;
end;
$$;

create function private.fact_subject_id(p_fact core.facts)
returns uuid
language sql
immutable
set search_path = ''
as $$ select coalesce(p_fact.company_id, p_fact.contact_id, p_fact.enrollment_id, p_fact.deal_id) $$;

create function private.subject_column(p_entity text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_column text := (select e.subject_column from private.entities() e where e.entity = p_entity);
begin
  if v_column is null then
    perform private.invalid('unknown_entity', p_entity);
  end if;
  return v_column;
end;
$$;

create function private.core_fields()
returns table (entity text, key text, type text)
language sql
immutable
set search_path = ''
as $$
  values
    ('company', 'name', 'text'),
    ('company', 'legal_name', 'text'),
    ('company', 'tax_no', 'text'),
    ('company', 'reg_no', 'text'),
    ('company', 'phone', 'text'),
    ('company', 'address', 'text'),
    ('contact', 'full_name', 'text'),
    ('contact', 'email', 'email'),
    ('contact', 'phone_e164', 'phone')
$$;

create function private.is_core_field(p_entity text, p_key text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select exists (select 1 from private.core_fields() c where c.entity = p_entity and c.key = p_key) $$;

create function private.field_scope_matches(p_entity text, p_field_campaign_id uuid, p_campaign_id uuid)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_entity <> 'enrollment' or p_field_campaign_id is null or p_campaign_id is null or p_field_campaign_id = p_campaign_id
$$;

create function private.require_subject(p_workspace_id uuid, p_entity text, p_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_table text;
  v_mergeable boolean;
  v_not_found text;
  v_merged text;
  v_row jsonb;
begin
  select e.table_name, e.mergeable, e.not_found_code, e.merged_code
  into v_table, v_mergeable, v_not_found, v_merged
  from private.entities() e where e.entity = p_entity;
  if v_table is null then
    perform private.invalid('unknown_entity', p_entity);
  end if;
  execute format('select to_jsonb(t) from core.%I t where workspace_id = $1 and id = $2', v_table)
    into v_row using p_workspace_id, p_id;
  if v_row is null then
    perform private.not_found(v_not_found);
  end if;
  if v_mergeable and v_row ->> 'merged_into_id' is not null then
    perform private.invalid(v_merged);
  end if;
end;
$$;

create function private.field_spec(p_workspace_id uuid, p_entity text, p_subject_id uuid, p_key text, out type text, out options jsonb)
language plpgsql
stable
set search_path = ''
as $$
begin
  select c.type, '{}'::jsonb into type, options from private.core_fields() c where c.entity = p_entity and c.key = p_key;
  if type is not null then
    return;
  end if;
  select f.type, f.options into type, options
  from core.field_definitions f
  where f.workspace_id = p_workspace_id
    and f.entity = p_entity
    and f.key = p_key
    and private.field_scope_matches(
      p_entity,
      f.campaign_id,
      (select e.campaign_id from core.enrollments e where p_entity = 'enrollment' and e.workspace_id = p_workspace_id and e.id = p_subject_id)
    );
  if type is null then
    perform private.invalid('unknown_field', p_key);
  end if;
end;
$$;

create function private.field_value_matches(p_type text, p_options jsonb, p_value jsonb)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_text text := p_value #>> '{}';
  v_is_string boolean := jsonb_typeof(p_value) = 'string';
begin
  if p_value is null then
    return true;
  end if;
  case p_type
    when 'text' then return v_is_string and btrim(v_text) <> '';
    when 'number' then return jsonb_typeof(p_value) = 'number';
    when 'boolean' then return jsonb_typeof(p_value) = 'boolean';
    when 'date' then return v_is_string and v_text ~ '^\d{4}-\d{2}-\d{2}$' and pg_input_is_valid(v_text, 'date');
    when 'url' then return v_is_string and private.is_http_url(v_text);
    when 'select' then return v_is_string and p_options -> 'choices' ? v_text;
    when 'email' then return v_is_string and private.is_email(v_text);
    when 'phone' then return v_is_string and private.is_e164(v_text);
    else
      perform private.invalid('unknown_field_type', p_type);
      return false;
  end case;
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
  p_crawl_run_id uuid default null,
  p_observed_at timestamptz default null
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
  if not private.field_value_matches(v_spec.type, v_spec.options, v_value) then
    perform private.invalid('invalid_field_value', format('%s expects %s', p_key, v_spec.type));
  end if;
  execute format(
    'insert into core.facts (workspace_id, %I, field_key, value, source, source_url, enricher_id, crawl_run_id, observed_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, coalesce($9, clock_timestamp()))
     returning id',
    private.subject_column(p_entity)
  ) into v_id using p_workspace_id, p_subject_id, p_key, v_value, p_source, p_source_url, p_enricher_id, p_crawl_run_id, p_observed_at;
  return v_id;
end;
$$;

create function private.fact_entity(p_fact core.facts)
returns text
language sql
stable
set search_path = ''
as $$
  select e.entity from private.entities() e where to_jsonb(p_fact) ->> e.subject_column is not null
$$;

create function private.winning_fact(p_workspace_id uuid, p_entity text, p_subject_id uuid, p_key text)
returns core.facts
language plpgsql
stable
set search_path = ''
as $$
declare
  v_fact core.facts;
begin
  execute format(
    'select * from core.facts
     where workspace_id = $1 and %I = $2 and field_key = $3 and retracted_at is null
     order by priority desc, observed_at desc, seq desc
     limit 1',
    private.subject_column(p_entity)
  ) into v_fact using p_workspace_id, p_subject_id, p_key;
  return v_fact;
end;
$$;

create function private.project_field(p_workspace_id uuid, p_entity text, p_subject_id uuid, p_key text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_table text := private.entity_table(p_entity);
  v_value jsonb := (private.winning_fact(p_workspace_id, p_entity, p_subject_id, p_key)).value;
  v_previous text := coalesce(current_setting('crm.projecting', true), '');
begin
  perform set_config('crm.projecting', 'on', true);
  if private.is_core_field(p_entity, p_key) then
    execute format(
      'update core.%I set %I = $1 where workspace_id = $2 and id = $3 and %I is distinct from $1',
      v_table, p_key, p_key
    ) using v_value #>> '{}', p_workspace_id, p_subject_id;
  else
    execute format(
      'update core.%I
       set attributes = case when $1::jsonb is null then attributes - $4 else jsonb_set(attributes, array[$4], $1::jsonb) end
       where workspace_id = $2 and id = $3 and attributes -> $4 is distinct from $1::jsonb',
      v_table
    ) using v_value, p_workspace_id, p_subject_id, p_key;
  end if;
  perform set_config('crm.projecting', v_previous, true);
exception
  when unique_violation then
    perform private.invalid('value_taken', p_key);
end;
$$;

create function private.project_fact()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_fact core.facts := case when tg_op = 'DELETE' then old else new end;
begin
  perform private.project_field(
    v_fact.workspace_id,
    private.fact_entity(v_fact),
    private.fact_subject_id(v_fact),
    v_fact.field_key
  );
  return null;
end;
$$;

create trigger facts_project
  after insert or update of retracted_at or delete on core.facts
  for each row execute function private.project_fact();

create function private.keep_fact_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.retracted_at is not null
     or (to_jsonb(new) - 'retracted_at' - 'updated_at' - 'priority') is distinct from (to_jsonb(old) - 'retracted_at' - 'updated_at' - 'priority') then
    perform private.invalid('fact_immutable');
  end if;
  return new;
end;
$$;

create trigger facts_immutable
  before update on core.facts
  for each row execute function private.keep_fact_immutable();

create function private.guard_projection()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_entity text := (select e.entity from private.entities() e where e.table_name = tg_table_name);
  v_new jsonb := to_jsonb(new);
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
begin
  if current_setting('crm.projecting', true) = 'on' then
    return new;
  end if;
  if (v_new -> 'attributes') is distinct from coalesce(v_old -> 'attributes', '{}'::jsonb)
     or exists (
       select 1 from private.core_fields() c
       where c.entity = v_entity and nullif(v_new -> c.key, 'null'::jsonb) is distinct from nullif(v_old -> c.key, 'null'::jsonb)
     ) then
    perform private.forbidden('projection_owned');
  end if;
  return new;
end;
$$;

create trigger companies_guard_projection before insert or update on core.companies
  for each row execute function private.guard_projection();
create trigger contacts_guard_projection before insert or update on core.contacts
  for each row execute function private.guard_projection();
create trigger enrollments_guard_projection before insert or update on core.enrollments
  for each row execute function private.guard_projection();
create trigger deals_guard_projection before insert or update on core.deals
  for each row execute function private.guard_projection();

create function private.require_field_key_available()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if private.is_core_field(new.entity, new.key) then
    perform private.invalid('field_key_reserved', new.key);
  end if;
  perform pg_advisory_xact_lock(hashtextextended(new.workspace_id::text || new.entity || new.key, 0));
  if exists (
    select 1 from core.field_definitions f
    where f.workspace_id = new.workspace_id
      and f.entity = new.entity
      and f.key = new.key
      and f.id <> new.id
      and private.field_scope_matches(new.entity, f.campaign_id, new.campaign_id)
  ) then
    perform private.invalid('field_key_taken', new.key);
  end if;
  return new;
end;
$$;

create trigger field_definitions_key_available
  before insert or update of key, entity, campaign_id on core.field_definitions
  for each row execute function private.require_field_key_available();
create trigger field_definitions_key_immutable
  before update of key on core.field_definitions
  for each row execute function private.freeze_column('key', 'field_key_immutable');
create trigger field_definitions_entity_immutable
  before update of entity on core.field_definitions
  for each row execute function private.freeze_column('entity', 'field_entity_immutable');

create function private.require_field_definition(
  p_entity text,
  p_key text,
  p_label text,
  p_type text,
  p_options jsonb,
  p_campaign_id uuid
)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  perform private.subject_column(p_entity);
  if p_key is null or not pg_input_is_valid(p_key, 'core.field_key') then
    perform private.invalid('invalid_field_key', p_key);
  end if;
  if coalesce(btrim(p_label), '') = '' then
    perform private.invalid('invalid_label');
  end if;
  if not coalesce(p_type = any (private.field_types()), false) then
    perform private.invalid('invalid_field_type', p_type);
  end if;
  if jsonb_typeof(p_options) is distinct from 'object'
     or (p_type = 'select' and not coalesce(jsonb_typeof(p_options -> 'choices') = 'array' and jsonb_array_length(p_options -> 'choices') > 0, false)) then
    perform private.invalid('invalid_field_options');
  end if;
  if p_campaign_id is not null and p_entity <> 'enrollment' then
    perform private.invalid('campaign_scope_enrollment_only');
  end if;
end;
$$;

create function private.projected_values(p_workspace_id uuid, p_entity text, p_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_row jsonb;
begin
  execute format('select to_jsonb(t) from core.%I t where workspace_id = $1 and id = $2', private.entity_table(p_entity))
    into v_row using p_workspace_id, p_id;
  return (v_row -> 'attributes') || coalesce((
    select jsonb_object_agg(c.key, v_row -> c.key) from private.core_fields() c where c.entity = p_entity
  ), '{}');
end;
$$;

create function private.record_field_changes(
  p_workspace_id uuid,
  p_entity text,
  p_id uuid,
  p_before jsonb,
  p_keys text[],
  p_source text
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_after jsonb := private.projected_values(p_workspace_id, p_entity, p_id);
  v_changes jsonb;
begin
  select jsonb_object_agg(k, jsonb_build_object('from', nullif(p_before -> k, 'null'::jsonb), 'to', nullif(v_after -> k, 'null'::jsonb)))
  into v_changes
  from unnest(p_keys) k
  where nullif(p_before -> k, 'null'::jsonb) is distinct from nullif(v_after -> k, 'null'::jsonb);
  if v_changes is null then
    return;
  end if;
  perform private.record_activity(
    p_workspace_id, 'fields.changed',
    jsonb_build_object(private.subject_column(p_entity), p_id),
    jsonb_build_object('entity', p_entity, 'id', p_id, 'source', p_source, 'changes', v_changes)
  );
end;
$$;

create function private.write_fields(
  p_workspace_id uuid,
  p_entity text,
  p_id uuid,
  p_values jsonb,
  p_source text,
  p_source_url text default null,
  p_enricher_id uuid default null,
  p_crawl_run_id uuid default null
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_before jsonb := private.projected_values(p_workspace_id, p_entity, p_id);
  v_fact_ids jsonb := '{}';
  v_key text;
  v_value jsonb;
begin
  if jsonb_typeof(p_values) is distinct from 'object' then
    perform private.invalid('values_must_be_object');
  end if;
  for v_key, v_value in select key, value from jsonb_each(p_values) loop
    v_fact_ids := v_fact_ids || jsonb_build_object(
      v_key, private.write_fact(p_workspace_id, p_entity, p_id, v_key, v_value, p_source, p_source_url, p_enricher_id, p_crawl_run_id)
    );
  end loop;
  perform private.record_field_changes(
    p_workspace_id, p_entity, p_id, v_before, array(select jsonb_object_keys(p_values)), p_source
  );
  return v_fact_ids;
end;
$$;

create function api_v1.set_fields(
  p_entity text,
  p_id uuid,
  p_values jsonb,
  p_source text default 'manual',
  p_source_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
begin
  perform private.require_subject(v_workspace_id, p_entity, p_id);
  return private.write_fields(v_workspace_id, p_entity, p_id, p_values, p_source, p_source_url);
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
  v_fact core.facts;
  v_entity text;
  v_subject_id uuid;
  v_before jsonb;
begin
  select * into v_fact from core.facts where workspace_id = v_workspace_id and id = p_fact_id;
  if v_fact.id is null then
    perform private.not_found('fact_not_found');
  end if;
  if v_fact.retracted_at is not null then
    return;
  end if;
  v_entity := private.fact_entity(v_fact);
  v_subject_id := private.fact_subject_id(v_fact);
  v_before := private.projected_values(v_workspace_id, v_entity, v_subject_id);
  update core.facts set retracted_at = now() where workspace_id = v_workspace_id and id = p_fact_id;
  perform private.record_field_changes(v_workspace_id, v_entity, v_subject_id, v_before, array[v_fact.field_key::text], 'retraction');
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
  v_options jsonb := coalesce(p_options, '{}');
  v_id uuid;
begin
  perform private.require_field_definition(p_entity, p_key, p_label, p_type, v_options, p_campaign_id);
  select id into v_id from core.field_definitions
  where workspace_id = v_workspace_id and entity = p_entity and key = p_key
    and campaign_id is not distinct from p_campaign_id and type = p_type;
  if v_id is not null then
    update core.field_definitions set label = p_label, options = v_options where id = v_id;
    return v_id;
  end if;
  if p_campaign_id is not null
     and not exists (select 1 from core.campaigns where workspace_id = v_workspace_id and id = p_campaign_id) then
    perform private.not_found('campaign_not_found');
  end if;
  insert into core.field_definitions (workspace_id, campaign_id, entity, key, label, type, options)
  values (v_workspace_id, p_campaign_id, p_entity, p_key, p_label, p_type, v_options)
  returning id into v_id;
  return v_id;
end;
$$;
