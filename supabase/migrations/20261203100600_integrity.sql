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
    perform private.invalid('pipeline_kind_mismatch', format('expected a %s pipeline', v_expected));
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

create function private.freeze_pipeline_kind()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind <> old.kind then
    perform private.invalid('pipeline_kind_immutable');
  end if;
  return new;
end;
$$;

create trigger pipelines_kind_immutable
  before update of kind on core.pipelines
  for each row execute function private.freeze_pipeline_kind();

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
      and m.role in ('owner', 'member')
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

create function private.require_boolean_company_field()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from core.field_definitions f
    where f.workspace_id = new.workspace_id
      and f.id = new.field_definition_id
      and f.entity = 'company'
      and f.type = 'boolean'
      and f.campaign_id is null
  ) then
    perform private.invalid('signal_field_must_be_boolean_company_field');
  end if;
  return new;
end;
$$;

create trigger signals_boolean_field
  before insert or update of field_definition_id on core.signals
  for each row execute function private.require_boolean_company_field();

create function private.freeze_signal_field_shape()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.entity, new.type, new.campaign_id) is distinct from (old.entity, old.type, old.campaign_id)
     and exists (select 1 from core.signals s where s.workspace_id = new.workspace_id and s.field_definition_id = new.id) then
    perform private.invalid('field_used_by_signal');
  end if;
  return new;
end;
$$;

create trigger field_definitions_signal_shape
  before update of entity, type, campaign_id on core.field_definitions
  for each row execute function private.freeze_signal_field_shape();
