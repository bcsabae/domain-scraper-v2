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
  pipeline_kind_mismatch: 'A campaign needs an outreach pipeline, not a sales pipeline.',
  invalid_send_mode: 'Choose draft only or scheduled sending.',
  invalid_campaign_status: 'Choose active, paused or finished.',
  invalid_pipeline: 'Give the pipeline a name and choose outreach or sales.',
  invalid_stage_key: 'A stage key starts with a letter and uses only lowercase letters, digits and _.',
  invalid_stage_kind: 'A stage is open, won or lost.',
  invalid_stage_automatic: 'The automatic flag must be on or off.',
  pipeline_kind_immutable: 'The kind of an existing pipeline cannot be changed.',
  template_required: 'Every email step needs a template.',
  invalid_delay: 'The delay must be zero or more days.',
  invalid_step_channel: 'A step is an email or a call.',
  invalid_template_key: 'A template key uses lowercase letters, digits, _ and -, and starts with a letter or digit.',
  template_text_required: 'Write a subject and a body.',
  invalid_placeholder: 'A placeholder is not valid. Use lowercase names such as {{first_name}}.',
  invalid_suppression: 'This is not a valid email, domain or phone number for the chosen kind.',
  invalid_signal: 'The signal value does not fit its kind.',
  invalid_signal_target: 'Choose whether the signal reads the page text or its HTML.',
  field_key_required: 'Choose the field this signal fills.',
  invalid_field_key: 'A field key starts with a letter and uses only lowercase letters, digits and _.',
  signal_field_must_be_boolean_company_field: 'A signal can only fill a yes/no company field.',
  invalid_url: 'Use a public https:// address.',
  unknown_event: 'This event does not exist.',
  invalid_secret_ref: 'This secret reference does not belong to this workspace.',
  invalid_workspace_settings: 'The workspace settings are not valid.',
  enricher_provider_required: 'The enricher settings need a provider.',
  contact_value_required: 'Give an email, a phone or a name.',
  company_not_found: 'This company no longer exists. Reload the list.',
  message_not_found: 'This message no longer exists. Reload the list.',
  campaign_not_found: 'This campaign no longer exists. Reload the list.',
  invalid_credentials: 'The email or password is wrong.',
  no_app_access: 'This login cannot use the app.',
  workspace_changed: 'The workspace changed while this was running. Nothing was saved; try again.',
  session_expired: 'Your session has expired. Sign in again.',
  network_error: 'The server cannot be reached. Check the connection and try again.',
  call_not_allowed: 'This action is not available in the app.',
  campaign_required: 'Choose a campaign first.',
  campaign_view_not_object: 'The saved table and reason settings of this campaign are damaged. Ask the owner to reset them.',
  blocked_by_signal: 'A signal marked this website as blocked.',
  invalid_country: 'The country is not a valid two-letter code.',
  mailbox_reauth_required: 'The mailbox must be connected again.',
  mailbox_not_connected: 'The mailbox is not connected.',
  mailbox_account_mismatch: 'The connected mailbox is a different account than the sender.',
  gmail_unreachable: 'Gmail could not be reached. It is tried again later.',
  gmail_token_refresh_rejected: 'Gmail refused the connection. Connect the mailbox again.',
  gmail_token_refresh_unavailable: 'Gmail could not renew the connection right now. It is tried again later.',
  serpapi_search_failed: 'The Maps search service failed. Try again later.',
  registry_identifier_missing: 'The company has no tax or registration number to look up.',
  registry_result_empty: 'The registry found no company for its tax or registration number.',
  run_deadline_exceeded: 'It took too long and was stopped.',
  run_crashed: 'It stopped with an error.',
  job_cancelled: 'It was stopped before it finished.',
};

const USER_DETAIL_REASONS: ReadonlySet<string> = new Set([
  'empty_placeholder',
  'unknown_campaign_stage',
  'invalid_profile_config',
  'invalid_placeholder',
  'unknown_field',
]);

const KIND_MESSAGES: Readonly<Record<ErrorKind, string>> = {
  invalid: 'This cannot be done with these values.',
  forbidden: 'You are not allowed to do this.',
  not_found: 'This record no longer exists. Reload the list.',
  retry_later: 'Something is in progress. Try again in a few seconds.',
  auth: 'Your session has expired. Sign in again.',
  network: 'The server cannot be reached. Check the connection and try again.',
  unknown: 'Something went wrong.',
};

export function knownErrorText(reason: string): string | null {
  return MESSAGES[reason] ?? null;
}

export class CrmError extends Error {
  readonly kind: ErrorKind;
  readonly code: string;
  readonly reason: string;
  readonly details: string;
  readonly debugMessage: string;

  constructor(kind: ErrorKind, code: string, reason: string, details = '', debugMessage = '') {
    super(reason);
    this.name = 'CrmError';
    this.kind = kind;
    this.code = code;
    this.reason = reason;
    this.details = details;
    this.debugMessage = debugMessage;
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
  const debugMessage = typeof body.message === 'string' ? body.message : '';
  if (body.name === 'AuthRetryableFetchError') return new CrmError('network', code, 'network_error', '', debugMessage);
  if (code === 'invalid_credentials') return new CrmError('auth', code, 'invalid_credentials', '', debugMessage);
  return new CrmError('auth', code, 'session_expired', '', debugMessage);
}

export function errorReasonOf(text: string | null | undefined): string | null {
  const reason = text?.split(':')[0]?.trim() ?? '';
  return isSnakeCode(reason) ? reason : null;
}

export function toCrmError(error: unknown): CrmError {
  if (error instanceof CrmError) return error;
  if (error instanceof TypeError) return new CrmError('network', 'network', 'network_error', '', error.message);
  if (typeof error !== 'object' || error === null) return new CrmError('unknown', 'unknown', 'unknown_error', '', String(error));
  const body = error as ErrorBody;
  if (typeof body.name === 'string' && body.name.startsWith('Auth')) return fromAuthError(body);
  const code = typeof body.code === 'string' ? body.code : 'unknown';
  const message = typeof body.message === 'string' ? body.message : '';
  const details = typeof body.details === 'string' ? body.details : '';
  if (message.startsWith('TypeError: Failed to fetch') || message.startsWith('FetchError')) {
    return new CrmError('network', code, 'network_error', '', message);
  }
  const kind = KIND_BY_CODE[code] ?? 'unknown';
  const reason = isSnakeCode(message) ? message : code;
  const debugMessage = [reason === message ? '' : message, details].filter(Boolean).join(' | ');
  return new CrmError(kind, code, reason, USER_DETAIL_REASONS.has(reason) ? details : '', debugMessage);
}
