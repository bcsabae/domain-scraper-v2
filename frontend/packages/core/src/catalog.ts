import type { Role, RpcName, ViewName } from './api';

export type RpcAccess = 'client' | 'owner' | 'worker' | 'service';

export interface RpcSpec {
  readonly access: RpcAccess;
  readonly refreshes: readonly ViewName[];
}

const company = ['companies', 'company_detail', 'campaign_board', 'enrollment_detail', 'facts', 'timeline'] as const;
const contact = ['contacts', 'companies', 'company_detail', 'campaign_board', 'enrollment_detail', 'inbox', 'my_tasks', 'timeline'] as const;
const lead = ['campaign_board', 'enrollment_detail', 'campaigns', 'companies', 'company_detail', 'timeline'] as const;
const message = ['inbox', 'enrollment_detail', 'campaign_board', 'campaigns', 'companies', 'timeline', 'jobs'] as const;
const deal = ['deal_board', 'campaigns', 'companies', 'company_detail', 'enrollment_detail', 'campaign_board', 'timeline'] as const;
const task = ['my_tasks', 'companies', 'enrollment_detail', 'timeline'] as const;
const note = ['timeline', 'companies', 'company_detail', 'enrollment_detail'] as const;
const fieldValues = [...company, 'contacts', 'deal_board', 'inbox', 'my_tasks'] as const;
const merged = [...company, 'contacts', 'deal_board', 'inbox', 'my_tasks', 'campaigns'] as const;
const queued = ['jobs', 'campaign_board', 'crawl_runs'] as const;
const archived = ['companies', 'contacts', 'campaigns', 'company_detail', 'campaign_board'] as const;

const client = (...refreshes: ViewName[]): RpcSpec => ({ access: 'client', refreshes });
const owner = (...refreshes: ViewName[]): RpcSpec => ({ access: 'owner', refreshes });
const worker: RpcSpec = { access: 'worker', refreshes: [] };
const service: RpcSpec = { access: 'service', refreshes: [] };

export const RPC_CATALOG = {
  activate_template: client('templates'),
  add_note: client(...note),
  add_presence: client(...company),
  add_suppression: client('suppressions', 'campaign_board', 'inbox'),
  add_to_segment: client('segments'),
  approve_message: client(...message),
  archive: client(...archived, 'inbox', 'my_tasks'),
  assign_owner: client('companies', 'company_detail', 'campaign_board', 'enrollment_detail', 'deal_board', 'my_tasks'),
  backfill_signal: client('jobs', 'facts', 'companies', 'company_detail', 'campaign_board'),
  check_oauth_state: service,
  claim_jobs: worker,
  close_deal: client(...deal),
  complete_job: worker,
  complete_task: client(...task),
  create_campaign: client('campaigns'),
  create_deal: client(...deal),
  create_gmail_draft: client(...message),
  create_task: client(...task),
  define_field: client('field_definitions'),
  delete_webhook: client('webhooks'),
  draft_message: client(...message),
  enroll: client(...lead, 'jobs'),
  erase_company: owner(...merged, 'suppressions'),
  erase_contact: owner(...contact, 'suppressions'),
  fail_job: worker,
  ingest_lead: service,
  maps_search: client('jobs'),
  mark_sent: client(...message),
  merge_companies: client(...merged),
  merge_contacts: client(...merged),
  move_deal: client(...deal),
  move_stage: client(...lead),
  pick_contact: client(...contact),
  queue_crawl: client(...queued),
  read_secret: worker,
  release_job: worker,
  remove_from_segment: client('segments'),
  remove_suppression: owner('suppressions', 'campaign_board', 'inbox'),
  renew_job: worker,
  restore: client(...archived, 'inbox', 'my_tasks'),
  retract_fact: client(...fieldValues),
  rotate_ingest_key: owner('workspaces'),
  run_enricher: client(...queued),
  save_crawl_run: worker,
  save_enricher: client('enrichers'),
  save_mail_account: client('sender_identities'),
  save_messages: worker,
  save_pipeline: client('pipelines', 'stages', 'campaigns', 'campaign_board', 'deal_board'),
  save_qualification_rules: client('qualification_rules', 'campaign_board'),
  save_registry_result: worker,
  save_scrape_profile: client('scrape_profiles'),
  save_segment: client('segments'),
  save_sender_identity: client('sender_identities'),
  save_sequence_steps: client('sequence_steps'),
  save_signal: client('signals'),
  save_template: client('templates'),
  save_webhook: client('webhooks'),
  schedule_message: client(...message),
  segment_companies: client(),
  send_now: client(...message),
  set_fields: client(...fieldValues),
  set_primary_contact: client(...contact),
  start_mailbox_connect: owner('sender_identities'),
  store_mailbox_token: service,
  store_secret: owner('scrape_profiles', 'webhooks'),
  sync_relevance: worker,
  trigger_webhook: client('jobs'),
  unschedule_message: client(...message),
  update_campaign: client('campaigns', 'campaign_board'),
  update_field: client('field_definitions'),
  update_workspace_settings: owner('workspaces'),
  upsert_company: client(...company),
  upsert_contact: client(...contact),
} as const satisfies Record<RpcName, RpcSpec>;

const EVENT_REFRESHES: Readonly<Record<string, readonly ViewName[]>> = {
  'company.created': ['companies', 'campaign_board'],
  'company.merged': merged,
  'contact.picked': contact,
  'fields.changed': fieldValues,
  'enrollment.created': lead,
  'enrollment.stage_changed': lead,
  'message.drafted': message,
  'message.sent': message,
  'message.received': message,
  'task.due': task,
  'deal.created': deal,
  'deal.stage_changed': deal,
  'deal.closed': deal,
  'crawl.finished': ['crawl_runs', 'campaign_board', 'company_detail', 'companies', 'facts', 'jobs', 'timeline'],
  'job.dead': ['jobs', 'campaign_board'],
  note,
};

export function refreshesForRpc(name: RpcName): readonly ViewName[] {
  return RPC_CATALOG[name].refreshes;
}

export function refreshesForEvent(type: string): readonly ViewName[] | 'all' {
  return EVENT_REFRESHES[type] ?? 'all';
}

export function canCall(name: RpcName, role: Role | null): boolean {
  const { access } = RPC_CATALOG[name];
  if (access === 'client') return role === 'owner' || role === 'member' || role === 'integration';
  if (access === 'owner') return role === 'owner';
  return false;
}
