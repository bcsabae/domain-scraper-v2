create function private.require_pipeline_kind()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_expected text := tg_argv[0];
begin
  if not exists (
    select 1 from core.pipelines p
    where p.workspace_id = new.workspace_id and p.id = new.pipeline_id and p.kind = v_expected
  ) then
    perform private.invalid('pipeline_kind_mismatch', v_expected);
  end if;
  return new;
end;
$$;

create trigger campaigns_outreach_pipeline
  before insert or update of pipeline_id on core.campaigns
  for each row execute function private.require_pipeline_kind('outreach');

create trigger deals_sales_pipeline
  before insert or update of pipeline_id on core.deals
  for each row execute function private.require_pipeline_kind('sales');

create trigger pipelines_kind_immutable
  before update of kind on core.pipelines
  for each row execute function private.freeze_column('kind', 'pipeline_kind_immutable');

create trigger segments_kind_immutable
  before update of kind on core.segments
  for each row execute function private.freeze_column('kind', 'segment_kind_immutable');

create function private.require_person_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.owner_id is not null and not exists (
    select 1 from core.members m
    where m.workspace_id = new.workspace_id
      and m.user_id = new.owner_id
      and m.role = any (private.person_roles())
      and m.deactivated_at is null
  ) then
    perform private.invalid('owner_must_be_active_person');
  end if;
  return new;
end;
$$;

create trigger companies_person_owner before insert or update of owner_id on core.companies
  for each row execute function private.require_person_owner();
create trigger enrollments_person_owner before insert or update of owner_id on core.enrollments
  for each row execute function private.require_person_owner();
create trigger deals_person_owner before insert or update of owner_id on core.deals
  for each row execute function private.require_person_owner();
create trigger tasks_person_owner before insert or update of owner_id on core.tasks
  for each row execute function private.require_person_owner();

create function private.require_flat_merge()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_target_merged boolean;
  v_has_children boolean;
begin
  if new.merged_into_id is null then
    return new;
  end if;
  execute format('select merged_into_id is not null from %s where workspace_id = $1 and id = $2', tg_relid::regclass)
    into v_target_merged using new.workspace_id, new.merged_into_id;
  execute format('select exists (select 1 from %s where workspace_id = $1 and merged_into_id = $2)', tg_relid::regclass)
    into v_has_children using new.workspace_id, new.id;
  if v_target_merged or v_has_children then
    perform private.invalid('merge_depth_exceeded');
  end if;
  return new;
end;
$$;

create trigger companies_flat_merge before insert or update of merged_into_id on core.companies
  for each row execute function private.require_flat_merge();
create trigger contacts_flat_merge before insert or update of merged_into_id on core.contacts
  for each row execute function private.require_flat_merge();


create function private.is_signal_field(p_field core.field_definitions)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_field.entity = 'company' and p_field.type = 'boolean' and p_field.campaign_id is null
$$;

create function private.require_signal_field()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not coalesce((
    select private.is_signal_field(f) from core.field_definitions f
    where f.workspace_id = new.workspace_id and f.id = new.field_definition_id
  ), false) then
    perform private.invalid('signal_field_must_be_boolean_company_field');
  end if;
  return new;
end;
$$;

create trigger signals_boolean_field
  before insert or update of field_definition_id on core.signals
  for each row execute function private.require_signal_field();

create function private.keep_signal_field_shape()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.is_signal_field(new)
     and exists (select 1 from core.signals s where s.workspace_id = new.workspace_id and s.field_definition_id = new.id) then
    perform private.invalid('field_used_by_signal');
  end if;
  return new;
end;
$$;

create trigger field_definitions_signal_shape
  before update of entity, type, campaign_id on core.field_definitions
  for each row execute function private.keep_signal_field_shape();

create function private.derive_company_id()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(new);
begin
  if new.company_id is null then
    new.company_id := coalesce(
      (select c.company_id from core.contacts c
       where c.workspace_id = new.workspace_id and c.id = (v_row ->> 'contact_id')::uuid),
      (select e.company_id from core.enrollments e
       where e.workspace_id = new.workspace_id and e.id = (v_row ->> 'enrollment_id')::uuid),
      (select d.company_id from core.deals d
       where d.workspace_id = new.workspace_id and d.id = (v_row ->> 'deal_id')::uuid)
    );
  end if;
  return new;
end;
$$;

create trigger enrollments_derive_company before insert or update on core.enrollments
  for each row execute function private.derive_company_id();
create trigger messages_derive_company before insert or update on core.messages
  for each row execute function private.derive_company_id();
create trigger tasks_derive_company before insert or update on core.tasks
  for each row execute function private.derive_company_id();
create trigger activities_derive_company before insert or update on core.activities
  for each row execute function private.derive_company_id();

create function private.require_step_in_enrollment_campaign()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.step_id is not null and not exists (
    select 1
    from core.enrollments e
    join core.sequence_steps s on s.workspace_id = e.workspace_id and s.campaign_id = e.campaign_id
    where e.workspace_id = new.workspace_id and e.id = new.enrollment_id and s.id = new.step_id
  ) then
    perform private.invalid('step_not_in_enrollment_campaign');
  end if;
  return new;
end;
$$;

create trigger messages_step_campaign before insert or update of step_id, enrollment_id on core.messages
  for each row execute function private.require_step_in_enrollment_campaign();
create trigger tasks_step_campaign before insert or update of step_id, enrollment_id on core.tasks
  for each row execute function private.require_step_in_enrollment_campaign();

create function private.require_available_primary_contact()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.primary_contact_id is not null and exists (
    select 1 from core.contacts c
    where c.workspace_id = new.workspace_id
      and c.id = new.primary_contact_id
      and (c.merged_into_id is not null or c.archived_at is not null)
  ) then
    perform private.invalid('primary_contact_unavailable');
  end if;
  return new;
end;
$$;

create trigger companies_available_primary_contact before insert or update of primary_contact_id on core.companies
  for each row execute function private.require_available_primary_contact();

create function private.require_static_segment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from core.segments s
    where s.workspace_id = new.workspace_id and s.id = new.segment_id and s.kind = 'static'
  ) then
    perform private.invalid('segment_not_static');
  end if;
  return new;
end;
$$;

create trigger segment_members_static before insert or update on core.segment_members
  for each row execute function private.require_static_segment();

do $$
declare
  v_constraint record;
begin
  for v_constraint in
    select conrelid::regclass as table_name, conname
    from pg_constraint
    where contype = 'f' and connamespace = 'core'::regnamespace
  loop
    execute format('alter table %s alter constraint %I deferrable initially immediate', v_constraint.table_name, v_constraint.conname);
  end loop;
end;
$$;
