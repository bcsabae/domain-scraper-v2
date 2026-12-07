export type ErrorKind = 'invalid' | 'forbidden' | 'not_found' | 'retry_later' | 'auth' | 'network' | 'unknown';

const KIND_BY_CODE: Readonly<Record<string, ErrorKind>> = {
  '22023': 'invalid',
  '23514': 'invalid',
  '22P02': 'invalid',
  '42501': 'forbidden',
  P0002: 'not_found',
  PGRST116: 'not_found',
  '55000': 'retry_later',
  '54000': 'retry_later',
  PGRST301: 'auth',
  PGRST303: 'auth',
};

const MESSAGES: Readonly<Record<string, string>> = {
  workspace_ambiguous: 'Choose a workspace first.',
  invalid_workspace_header: 'The selected workspace is not valid. Choose it again.',
  not_a_member: 'You are not a member of this workspace.',
  forbidden: 'Your role is not allowed to do this.',
  owner_must_be_active_person: 'The owner must be a person in this workspace.',
  company_merged: 'This company was merged into another one. Reload to see it.',
  contact_merged: 'This contact was merged into another one. Reload to see it.',
  unknown_field: 'This field does not exist.',
  invalid_field_value: 'This value does not fit the field.',
  value_taken: 'Another record already has this value.',
  field_key_reserved: 'This field key is built in. Pick another.',
  field_key_taken: 'A field with this key already exists.',
  presence_taken: 'This website or profile already belongs to another company.',
  contact_belongs_to_other_company: 'This contact belongs to another company.',
  contact_not_in_company: 'This contact belongs to another company.',
  invalid_condition: 'The condition is not valid.',
  note_text_required: 'Write the note first.',
  primary_contact_unavailable: 'This contact is archived or merged. Pick another.',
  contacts_in_different_companies: 'These contacts belong to different companies.',
  empty_placeholder: 'The template needs values that this lead does not have yet.',
  no_recipient: 'This lead has no contact with an email address.',
  recipient_suppressed: 'This recipient is on the do-not-contact list.',
  no_active_template: 'The template has no active version.',
  no_email_step: 'The campaign has no email step for this.',
  message_status_conflict: 'The message changed in the meantime. Reload it.',
  sender_identity_required: 'Choose a sender first.',
  send_at_in_past: 'Choose a time in the future.',
  send_in_progress: 'The message is being sent right now. Try again in a few seconds.',
  enricher_disabled: 'This enricher is switched off.',
  maps_enricher_missing: 'No Maps search is set up for this workspace.',
  maps_search_already_queued: 'The same search is already running.',
  query_required: 'Type what to search for.',
  invalid_profile_config: 'The scrape profile settings are not valid.',
  default_scrape_profile_required: 'Keep one scrape profile as the default.',
  field_used_by_signal: 'A signal fills this field. Change the signal first.',
  webhook_not_manual: 'Only manual webhooks can be triggered.',
  unknown_source: 'This source is not known.',
  values_must_be_object: 'The values are not in the expected shape.',
  values_must_be_array: 'The values are not in the expected shape.',
  not_archivable: 'This kind of record cannot be archived.',
  unknown_entity: 'This kind of record is not known.',
  not_ownable: 'This kind of record has no owner.',
  subject_must_be_object: 'Choose what this is about.',
  subject_required: 'Choose what this is about.',
  merge_into_self: 'A record cannot be merged into itself.',
  merge_depth_exceeded: 'One of these records was already merged. Reload and try again.',
  segment_not_static: 'Records can only be added to or removed from a fixed list.',
  campaign_closed: 'This campaign is finished or archived.',
  campaign_name_required: 'Give the campaign a name.',
  pipeline_has_no_open_stage: 'The pipeline has no open stage to start in.',
  stage_not_found: 'This stage does not exist in the pipeline.',
  unknown_campaign_stage: 'The campaign settings name a stage the pipeline does not have.',
  invalid_campaign_settings: 'The campaign settings are not valid.',
  stage_in_use: 'This stage still has leads or deals. Move them first.',
  use_close_deal: 'Use Close deal to mark a deal as won or lost.',
  won_required: 'Choose whether the deal was won or lost.',
  pipeline_required: 'Choose a pipeline.',
  company_required: 'Choose a company.',
  deal_name_required: 'Give the deal a name.',
  invalid_credentials: 'The email or password is wrong.',
  no_app_access: 'This login cannot use the app.',
  session_expired: 'Your session has expired. Sign in again.',
  network_error: 'The server cannot be reached. Check the connection and try again.',
  call_not_allowed: 'This action is not available in the app.',
};

const KIND_MESSAGES: Readonly<Record<ErrorKind, string>> = {
  invalid: 'This cannot be done with these values.',
  forbidden: 'You are not allowed to do this.',
  not_found: 'This record no longer exists. Reload the list.',
  retry_later: 'Something is in progress. Try again in a few seconds.',
  auth: 'Your session has expired. Sign in again.',
  network: 'The server cannot be reached. Check the connection and try again.',
  unknown: 'Something went wrong.',
};

export class CrmError extends Error {
  readonly kind: ErrorKind;
  readonly code: string;
  readonly reason: string;
  readonly details: string;

  constructor(kind: ErrorKind, code: string, reason: string, details = '') {
    super(reason);
    this.name = 'CrmError';
    this.kind = kind;
    this.code = code;
    this.reason = reason;
    this.details = details;
  }

  get userMessage(): string {
    return MESSAGES[this.reason] ?? KIND_MESSAGES[this.kind];
  }
}

interface ErrorBody {
  code?: unknown;
  message?: unknown;
  details?: unknown;
  name?: unknown;
}

const isSnakeCode = (text: string) => /^[a-z][a-z0-9_]*$/.test(text);

function fromAuthError(body: ErrorBody): CrmError {
  const code = typeof body.code === 'string' ? body.code : 'auth_error';
  if (body.name === 'AuthRetryableFetchError') return new CrmError('network', code, 'network_error');
  if (code === 'invalid_credentials') return new CrmError('auth', code, 'invalid_credentials');
  return new CrmError('auth', code, 'session_expired');
}

export function toCrmError(error: unknown): CrmError {
  if (error instanceof CrmError) return error;
  if (error instanceof TypeError) return new CrmError('network', 'network', 'network_error', error.message);
  if (typeof error !== 'object' || error === null) return new CrmError('unknown', 'unknown', 'unknown_error', String(error));
  const body = error as ErrorBody;
  if (typeof body.name === 'string' && body.name.startsWith('Auth')) return fromAuthError(body);
  const code = typeof body.code === 'string' ? body.code : 'unknown';
  const message = typeof body.message === 'string' ? body.message : '';
  const details = typeof body.details === 'string' ? body.details : '';
  if (message.startsWith('TypeError: Failed to fetch') || message.startsWith('FetchError')) {
    return new CrmError('network', code, 'network_error', message);
  }
  const kind = KIND_BY_CODE[code] ?? 'unknown';
  const reason = isSnakeCode(message) ? message : code;
  return new CrmError(kind, code, reason, details || (reason === message ? '' : message));
}
