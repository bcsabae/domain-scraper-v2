create function private.presence_kinds()
returns text[]
language sql
immutable
set search_path = ''
as $$ select array['domain', 'maps', 'facebook', 'linkedin', 'other'] $$;

create function private.attach_presence(
  p_workspace_id uuid,
  p_company_id uuid,
  p_contact_id uuid,
  p_kind text,
  p_url text,
  p_identifier text default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_identifier text;
  v_existing core.presences;
  v_id uuid;
begin
  if not coalesce(p_kind = any (private.presence_kinds()), false) then
    perform private.invalid('invalid_presence_kind', p_kind);
  end if;
  v_identifier := private.normalize_presence(p_kind, p_url, p_identifier);
  select * into v_existing from core.presences p
  where p.workspace_id = p_workspace_id and p.kind = p_kind and p.identifier_norm = v_identifier;
  if v_existing.id is not null then
    if v_existing.company_id is not distinct from coalesce(p_company_id, v_existing.company_id)
       and v_existing.contact_id is not distinct from coalesce(p_contact_id, v_existing.contact_id) then
      return v_existing.id;
    end if;
    perform private.invalid('presence_taken', v_existing.id::text);
  end if;
  insert into core.presences (workspace_id, company_id, contact_id, kind, identifier_norm, url)
  values (p_workspace_id, p_company_id, p_contact_id, p_kind, v_identifier, p_url)
  returning id into v_id;
  return v_id;
end;
$$;

create function private.find_company(p_workspace_id uuid, p_country text, p_tax_no text, p_reg_no text, p_presences jsonb)
returns uuid
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select c.id from core.companies c
     where c.workspace_id = p_workspace_id and c.merged_into_id is null and p_tax_no is not null
       and c.country is not distinct from p_country and c.tax_no = p_tax_no),
    (select c.id from core.companies c
     where c.workspace_id = p_workspace_id and c.merged_into_id is null and p_reg_no is not null
       and c.country is not distinct from p_country and c.reg_no = p_reg_no),
    (select p.company_id from jsonb_array_elements(coalesce(p_presences, '[]')) item
     join core.presences p
       on p.workspace_id = p_workspace_id
      and p.kind = item ->> 'kind'
      and p.identifier_norm = private.normalize_presence(item ->> 'kind', item ->> 'url', item ->> 'identifier')
     where p.company_id is not null
     limit 1)
  )
$$;

create function private.require_country(p_country text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_country is not null and p_country !~ '^[A-Z]{2}$' then
    perform private.invalid('invalid_country', p_country);
  end if;
  return p_country;
end;
$$;

create function private.upsert_company(
  p_workspace_id uuid,
  p_values jsonb,
  p_presences jsonb,
  p_source text
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_values jsonb := coalesce(p_values, '{}');
  v_country text := private.require_country(v_values ->> 'country');
  v_fields jsonb := v_values - 'country' - 'source';
  v_presence jsonb;
  v_id uuid;
begin
  if jsonb_typeof(v_values) <> 'object' then
    perform private.invalid('values_must_be_object');
  end if;
  if jsonb_typeof(coalesce(p_presences, '[]')) <> 'array' then
    perform private.invalid('presences_must_be_array');
  end if;
  v_id := private.find_company(p_workspace_id, v_country, v_fields ->> 'tax_no', v_fields ->> 'reg_no', p_presences);
  if v_id is null then
    insert into core.companies (workspace_id, country, source)
    values (p_workspace_id, v_country, v_values ->> 'source')
    returning id into v_id;
    perform private.record_activity(p_workspace_id, 'company.created', jsonb_build_object('company_id', v_id),
      jsonb_build_object('company_id', v_id, 'source', v_values ->> 'source'));
  elsif v_country is not null then
    update core.companies set country = v_country where id = v_id and country is null;
  end if;
  perform private.write_fields(p_workspace_id, 'company', v_id, v_fields, p_source);
  for v_presence in select jsonb_array_elements(coalesce(p_presences, '[]')) loop
    perform private.attach_presence(p_workspace_id, v_id, null, v_presence ->> 'kind', v_presence ->> 'url', v_presence ->> 'identifier');
  end loop;
  return v_id;
end;
$$;

create function api_v1.upsert_company(p_values jsonb, p_presences jsonb default '[]', p_source text default 'manual')
returns uuid
language sql
security definer
set search_path = ''
begin atomic
  select private.upsert_company(private.user_workspace(), p_values, p_presences, p_source);
end;

create function api_v1.add_presence(
  p_company_id uuid,
  p_contact_id uuid,
  p_kind text,
  p_url text,
  p_identifier text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
begin
  if p_company_id is null and p_contact_id is null then
    perform private.invalid('subject_required');
  end if;
  if p_company_id is not null then
    perform private.require_subject(v_workspace_id, 'company', p_company_id);
  end if;
  if p_contact_id is not null then
    perform private.require_subject(v_workspace_id, 'contact', p_contact_id);
  end if;
  return private.attach_presence(v_workspace_id, p_company_id, p_contact_id, p_kind, p_url, p_identifier);
end;
$$;

create function private.contact_by_email(p_workspace_id uuid, p_email text)
returns core.contacts
language sql
stable
set search_path = ''
as $$
  select * from core.contacts c
  where c.workspace_id = p_workspace_id and c.merged_into_id is null and lower(c.email::text) = lower(p_email)
$$;

create function private.attach_contact_to_company(p_workspace_id uuid, p_contact core.contacts, p_company_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_contact.company_id is not null and p_contact.company_id <> p_company_id then
    perform private.invalid('contact_belongs_to_other_company');
  end if;
  update core.contacts
  set company_id = p_company_id, archived_at = null
  where workspace_id = p_workspace_id and id = p_contact.id;
end;
$$;

create function api_v1.pick_contact(
  p_company_id uuid,
  p_email text default null,
  p_phone text default null,
  p_name text default null,
  p_source_url text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_contact core.contacts;
  v_id uuid;
begin
  perform private.require_subject(v_workspace_id, 'company', p_company_id);
  if num_nonnulls(p_email, p_phone, p_name) = 0 then
    perform private.invalid('contact_value_required');
  end if;
  if p_email is not null then
    v_contact := private.contact_by_email(v_workspace_id, p_email);
  end if;
  if v_contact.id is null and p_phone is not null then
    select * into v_contact from core.contacts c
    where c.workspace_id = v_workspace_id and c.company_id = p_company_id and c.merged_into_id is null and c.phone_e164 = p_phone;
  end if;
  if v_contact.id is null then
    insert into core.contacts (workspace_id, company_id, kind, source)
    values (v_workspace_id, p_company_id, case when p_name is null then 'generic' else 'person' end, 'crawl_pick')
    returning id into v_id;
  else
    perform private.attach_contact_to_company(v_workspace_id, v_contact, p_company_id);
    v_id := v_contact.id;
  end if;
  perform private.write_fields(
    v_workspace_id, 'contact', v_id,
    jsonb_strip_nulls(jsonb_build_object('email', p_email, 'phone_e164', p_phone, 'full_name', p_name)),
    'manual', p_source_url
  );
  update core.companies set primary_contact_id = v_id where workspace_id = v_workspace_id and id = p_company_id;
  perform private.record_activity(v_workspace_id, 'contact.picked',
    jsonb_build_object('company_id', p_company_id, 'contact_id', v_id),
    jsonb_build_object('company_id', p_company_id, 'contact_id', v_id, 'source_url', p_source_url));
  return v_id;
end;
$$;

create function api_v1.upsert_contact(p_values jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_values jsonb := coalesce(p_values, '{}');
  v_company_id uuid := (v_values ->> 'company_id')::uuid;
  v_contact core.contacts;
  v_id uuid := (v_values ->> 'id')::uuid;
begin
  if jsonb_typeof(v_values) <> 'object' then
    perform private.invalid('values_must_be_object');
  end if;
  if v_company_id is not null then
    perform private.require_subject(v_workspace_id, 'company', v_company_id);
  end if;
  if v_id is not null then
    perform private.require_subject(v_workspace_id, 'contact', v_id);
    select * into v_contact from core.contacts where workspace_id = v_workspace_id and id = v_id;
  elsif v_values ->> 'email' is not null then
    v_contact := private.contact_by_email(v_workspace_id, v_values ->> 'email');
  end if;
  if v_contact.id is null then
    insert into core.contacts (workspace_id, company_id, kind, role, source)
    values (v_workspace_id, v_company_id, coalesce(v_values ->> 'kind', 'person'), v_values ->> 'role', coalesce(v_values ->> 'source', 'manual'))
    returning id into v_id;
  else
    v_id := v_contact.id;
    if v_company_id is not null then
      perform private.attach_contact_to_company(v_workspace_id, v_contact, v_company_id);
    end if;
    update core.contacts
    set kind = coalesce(v_values ->> 'kind', kind),
        role = case when v_values ? 'role' then v_values ->> 'role' else role end
    where workspace_id = v_workspace_id and id = v_id;
  end if;
  perform private.write_fields(
    v_workspace_id, 'contact', v_id,
    v_values - 'id' - 'company_id' - 'kind' - 'role' - 'source',
    'manual'
  );
  return v_id;
end;
$$;

create function private.set_primary_contact(p_workspace_id uuid, p_company_id uuid, p_contact_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_contact_id is not null and not exists (
    select 1 from core.contacts c
    where c.workspace_id = p_workspace_id and c.id = p_contact_id and c.company_id = p_company_id
  ) then
    perform private.invalid('contact_not_in_company');
  end if;
  update core.companies set primary_contact_id = p_contact_id where workspace_id = p_workspace_id and id = p_company_id;
end;
$$;

create function api_v1.set_primary_contact(p_company_id uuid, p_contact_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
begin
  perform private.require_subject(v_workspace_id, 'company', p_company_id);
  perform private.set_primary_contact(v_workspace_id, p_company_id, p_contact_id);
end;
$$;

create function private.copy_facts(p_workspace_id uuid, p_entity text, p_from uuid, p_to uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_column text := private.subject_column(p_entity);
begin
  execute format(
    'insert into core.facts (workspace_id, %1$I, field_key, value, source, enricher_id, crawl_run_id, source_url, observed_at)
     select workspace_id, $3, field_key, value, source, enricher_id, crawl_run_id, source_url, observed_at
     from core.facts
     where workspace_id = $1 and %1$I = $2 and retracted_at is null
     order by seq',
    v_column
  ) using p_workspace_id, p_from, p_to;
end;
$$;

create function private.fold_enrollment(p_workspace_id uuid, p_from uuid, p_into uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_company_id uuid := (select company_id from core.enrollments where workspace_id = p_workspace_id and id = p_into);
begin
  update core.messages set enrollment_id = p_into, company_id = v_company_id where workspace_id = p_workspace_id and enrollment_id = p_from;
  update core.tasks set enrollment_id = p_into, company_id = v_company_id where workspace_id = p_workspace_id and enrollment_id = p_from;
  update core.activities set enrollment_id = p_into, company_id = v_company_id where workspace_id = p_workspace_id and enrollment_id = p_from;
  update core.deals set enrollment_id = p_into where workspace_id = p_workspace_id and enrollment_id = p_from;
  perform private.copy_facts(p_workspace_id, 'enrollment', p_from, p_into);
  delete from core.enrollments where workspace_id = p_workspace_id and id = p_from;
end;
$$;

create function private.require_merge_pair(p_workspace_id uuid, p_entity text, p_loser uuid, p_winner uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_loser = p_winner then
    perform private.invalid('merge_into_self');
  end if;
  perform private.require_subject(p_workspace_id, p_entity, p_loser);
  perform private.require_subject(p_workspace_id, p_entity, p_winner);
end;
$$;

create function api_v1.merge_companies(p_loser uuid, p_winner uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_loser_primary uuid;
  v_pair record;
begin
  perform private.require_merge_pair(v_workspace_id, 'company', p_loser, p_winner);
  set constraints all deferred;

  update core.companies set merged_into_id = p_winner where workspace_id = v_workspace_id and merged_into_id = p_loser;
  select primary_contact_id into v_loser_primary from core.companies where workspace_id = v_workspace_id and id = p_loser;
  update core.companies set primary_contact_id = null, merged_into_id = p_winner where workspace_id = v_workspace_id and id = p_loser;

  for v_pair in
    select l.id as loser_enrollment, w.id as winner_enrollment
    from core.enrollments l
    join core.enrollments w on w.workspace_id = l.workspace_id and w.campaign_id = l.campaign_id and w.company_id = p_winner
    where l.workspace_id = v_workspace_id and l.company_id = p_loser
  loop
    perform private.fold_enrollment(v_workspace_id, v_pair.loser_enrollment, v_pair.winner_enrollment);
  end loop;

  update core.contacts set company_id = p_winner where workspace_id = v_workspace_id and company_id = p_loser;
  update core.presences set company_id = p_winner where workspace_id = v_workspace_id and company_id = p_loser;
  update core.enrollments set company_id = p_winner where workspace_id = v_workspace_id and company_id = p_loser;
  update core.deals set company_id = p_winner where workspace_id = v_workspace_id and company_id = p_loser;
  update core.messages set company_id = p_winner where workspace_id = v_workspace_id and company_id = p_loser;
  update core.tasks set company_id = p_winner where workspace_id = v_workspace_id and company_id = p_loser;
  update core.activities set company_id = p_winner where workspace_id = v_workspace_id and company_id = p_loser;
  update core.jobs set company_id = p_winner where workspace_id = v_workspace_id and company_id = p_loser;
  insert into core.segment_members (workspace_id, segment_id, company_id)
  select workspace_id, segment_id, p_winner from core.segment_members where workspace_id = v_workspace_id and company_id = p_loser
  on conflict do nothing;
  delete from core.segment_members where workspace_id = v_workspace_id and company_id = p_loser;

  perform private.copy_facts(v_workspace_id, 'company', p_loser, p_winner);
  update core.companies set primary_contact_id = coalesce(primary_contact_id, v_loser_primary)
  where workspace_id = v_workspace_id and id = p_winner;

  set constraints all immediate;
  perform private.record_activity(v_workspace_id, 'company.merged', jsonb_build_object('company_id', p_winner),
    jsonb_build_object('company_id', p_winner, 'merged_company_id', p_loser));
end;
$$;

create function api_v1.merge_contacts(p_loser uuid, p_winner uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_loser core.contacts;
  v_winner core.contacts;
  v_pair record;
begin
  perform private.require_merge_pair(v_workspace_id, 'contact', p_loser, p_winner);
  select * into v_loser from core.contacts where workspace_id = v_workspace_id and id = p_loser;
  select * into v_winner from core.contacts where workspace_id = v_workspace_id and id = p_winner;
  if v_loser.company_id is not null and v_loser.company_id is distinct from v_winner.company_id then
    perform private.invalid('contacts_in_different_companies');
  end if;
  set constraints all deferred;

  update core.contacts set merged_into_id = p_winner where workspace_id = v_workspace_id and merged_into_id = p_loser;
  update core.companies set primary_contact_id = p_winner where workspace_id = v_workspace_id and primary_contact_id = p_loser;
  update core.contacts set merged_into_id = p_winner where workspace_id = v_workspace_id and id = p_loser;

  for v_pair in
    select l.id as loser_enrollment, w.id as winner_enrollment
    from core.enrollments l
    join core.enrollments w on w.workspace_id = l.workspace_id and w.campaign_id = l.campaign_id and w.contact_id = p_winner
    where l.workspace_id = v_workspace_id and l.contact_id = p_loser
  loop
    perform private.fold_enrollment(v_workspace_id, v_pair.loser_enrollment, v_pair.winner_enrollment);
  end loop;

  update core.presences set contact_id = p_winner, company_id = coalesce(company_id, v_winner.company_id) where workspace_id = v_workspace_id and contact_id = p_loser;
  update core.enrollments set contact_id = p_winner, company_id = coalesce(company_id, v_winner.company_id) where workspace_id = v_workspace_id and contact_id = p_loser;
  update core.deals set contact_id = p_winner where workspace_id = v_workspace_id and contact_id = p_loser;
  update core.messages set contact_id = p_winner, company_id = coalesce(company_id, v_winner.company_id) where workspace_id = v_workspace_id and contact_id = p_loser;
  update core.tasks set contact_id = p_winner, company_id = coalesce(company_id, v_winner.company_id) where workspace_id = v_workspace_id and contact_id = p_loser;
  update core.activities set contact_id = p_winner, company_id = coalesce(company_id, v_winner.company_id) where workspace_id = v_workspace_id and contact_id = p_loser;
  perform private.copy_facts(v_workspace_id, 'contact', p_loser, p_winner);

  set constraints all immediate;
end;
$$;

create function private.archivable_table(p_entity text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_entity not in ('company', 'contact', 'campaign') then
    perform private.invalid('not_archivable', p_entity);
  end if;
  return case p_entity when 'company' then 'companies' when 'contact' then 'contacts' else 'campaigns' end;
end;
$$;

create function private.set_archived(p_entity text, p_id uuid, p_archived boolean)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_table text := private.archivable_table(p_entity);
  v_count integer;
begin
  execute format(
    'update core.%I set archived_at = case when $3 then coalesce(archived_at, now()) end where workspace_id = $1 and id = $2',
    v_table
  ) using v_workspace_id, p_id, p_archived;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    perform private.not_found(p_entity || '_not_found');
  end if;
  if p_entity = 'contact' and p_archived then
    update core.companies set primary_contact_id = null where workspace_id = v_workspace_id and primary_contact_id = p_id;
  end if;
end;
$$;

create function api_v1.archive(p_entity text, p_id uuid)
returns void
language sql
security definer
set search_path = ''
begin atomic
  select private.set_archived(p_entity, p_id, true);
end;

create function api_v1.restore(p_entity text, p_id uuid)
returns void
language sql
security definer
set search_path = ''
begin atomic
  select private.set_archived(p_entity, p_id, false);
end;

create function api_v1.add_note(p_subject jsonb, p_text text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
begin
  if coalesce(btrim(p_text), '') = '' then
    perform private.invalid('note_text_required');
  end if;
  return private.record_activity(
    v_workspace_id, 'note', private.require_subject_object(v_workspace_id, p_subject), jsonb_build_object('text', p_text)
  );
end;
$$;

create function private.task_kinds()
returns text[]
language sql
immutable
set search_path = ''
as $$ select array['call', 'meeting', 'todo'] $$;

create function api_v1.create_task(
  p_subject jsonb,
  p_kind text,
  p_due_at timestamptz,
  p_owner uuid default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_subject jsonb := private.require_subject_object(v_workspace_id, p_subject);
  v_id uuid;
begin
  if not coalesce(p_kind = any (private.task_kinds()), false) then
    perform private.invalid('invalid_task_kind', p_kind);
  end if;
  insert into core.tasks (workspace_id, company_id, contact_id, enrollment_id, deal_id, kind, due_at, owner_id, notes)
  values (
    v_workspace_id,
    (v_subject ->> 'company_id')::uuid, (v_subject ->> 'contact_id')::uuid,
    (v_subject ->> 'enrollment_id')::uuid, (v_subject ->> 'deal_id')::uuid,
    p_kind, p_due_at, coalesce(p_owner, case when private.my_role(v_workspace_id) = any (private.person_roles()) then (select auth.uid()) end), p_notes
  )
  returning id into v_id;
  return v_id;
end;
$$;

create function api_v1.complete_task(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
begin
  update core.tasks set done_at = coalesce(done_at, now()) where workspace_id = v_workspace_id and id = p_id;
  if not found then
    perform private.not_found('task_not_found');
  end if;
end;
$$;

create function api_v1.assign_owner(p_entity text, p_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_table text := case p_entity
    when 'company' then 'companies' when 'enrollment' then 'enrollments' when 'deal' then 'deals' when 'task' then 'tasks'
  end;
  v_count integer;
begin
  if v_table is null then
    perform private.invalid('not_ownable', p_entity);
  end if;
  execute format('update core.%I set owner_id = $3 where workspace_id = $1 and id = $2', v_table)
    using v_workspace_id, p_id, p_user_id;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    perform private.not_found(p_entity || '_not_found');
  end if;
end;
$$;

create function private.normalize_suppression(p_kind text, p_value text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_value text := lower(btrim(p_value));
begin
  if p_kind = 'email' and v_value ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return v_value;
  elsif p_kind = 'domain' and private.normalize_domain(v_value) ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' then
    return private.normalize_domain(v_value);
  elsif p_kind = 'phone' and v_value ~ '^\+[1-9][0-9]{6,14}$' then
    return v_value;
  end if;
  perform private.invalid('invalid_suppression', p_kind);
  return null;
end;
$$;

create function api_v1.add_suppression(p_kind text, p_value text, p_reason text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
  v_id uuid;
begin
  insert into core.suppressions (workspace_id, kind, value, reason)
  values (v_workspace_id, p_kind, private.normalize_suppression(p_kind, p_value), p_reason)
  on conflict (workspace_id, kind, value) do update set reason = coalesce(excluded.reason, core.suppressions.reason)
  returning id into v_id;
  return v_id;
end;
$$;

create function api_v1.remove_suppression(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := private.user_workspace();
begin
  delete from core.suppressions where workspace_id = v_workspace_id and id = p_id;
  if not found then
    perform private.not_found('suppression_not_found');
  end if;
end;
$$;

create function private.is_suppressed(p_workspace_id uuid, p_email text, p_phone text default null)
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
        or (s.kind = 'domain' and s.value = lower(split_part(p_email, '@', 2)))
        or (s.kind = 'phone' and s.value = p_phone)
      )
  )
$$;

grant execute on all functions in schema api_v1 to authenticated;
