import type { CrmError, Json, ViewRow } from '@crm/core';
import { wholeNumber } from '../parts/listEdit';

export type Campaign = ViewRow<'campaigns'>;
export type SendMode = 'draft_only' | 'scheduled';
export type CampaignStatus = 'active' | 'paused' | 'finished';

export const STAGE_SETTINGS = ['stage_on_sent', 'stage_on_reply', 'stage_on_deal'] as const;
export type StageSetting = (typeof STAGE_SETTINGS)[number];

export interface CampaignDraft {
  name: string;
  pipeline_id: string;
  sender_identity_id: string;
  scrape_profile_id: string;
  default_send_mode: SendMode;
  status: CampaignStatus;
  stage_on_sent: string;
  stage_on_reply: string;
  stage_on_deal: string;
  send_delay_minutes: string;
}

export type CampaignField = keyof CampaignDraft;
export type CampaignErrors = Partial<Record<CampaignField, string>>;

function settingsOf(row: Campaign | null): Record<string, Json | undefined> {
  const settings = row?.settings;
  return settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
}

const text = (value: Json | undefined) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');

export function campaignToDraft(row: Campaign | null): CampaignDraft {
  const settings = settingsOf(row);
  return {
    name: row?.name ?? '',
    pipeline_id: row?.pipeline_id ?? '',
    sender_identity_id: row?.sender_identity_id ?? '',
    scrape_profile_id: row?.scrape_profile_id ?? '',
    default_send_mode: row?.default_send_mode === 'scheduled' ? 'scheduled' : 'draft_only',
    status: (row?.status as CampaignStatus | undefined) ?? 'active',
    stage_on_sent: text(settings.stage_on_sent),
    stage_on_reply: text(settings.stage_on_reply),
    stage_on_deal: text(settings.stage_on_deal),
    send_delay_minutes: text(settings.send_delay_minutes),
  };
}

export function validateCampaign(draft: CampaignDraft): CampaignErrors {
  const errors: CampaignErrors = {};
  if (!draft.name.trim()) errors.name = 'Give the campaign a name.';
  if (!draft.pipeline_id) errors.pipeline_id = 'Choose a pipeline.';
  if (!draft.sender_identity_id) errors.sender_identity_id = 'Choose a sender.';
  if (draft.send_delay_minutes.trim() && wholeNumber(draft.send_delay_minutes) === null) {
    errors.send_delay_minutes = 'Enter a whole number of minutes, 0 or more.';
  }
  return errors;
}

export function campaignSettings(draft: CampaignDraft): Record<string, Json> {
  const settings: Record<string, Json> = {};
  for (const key of STAGE_SETTINGS) if (draft[key]) settings[key] = draft[key];
  const delay = wholeNumber(draft.send_delay_minutes);
  if (delay !== null) settings.send_delay_minutes = delay;
  return settings;
}

function fullValues(draft: CampaignDraft): Record<string, Json> {
  return {
    name: draft.name.trim(),
    pipeline_id: draft.pipeline_id,
    sender_identity_id: draft.sender_identity_id,
    scrape_profile_id: draft.scrape_profile_id || null,
    default_send_mode: draft.default_send_mode,
    settings: campaignSettings(draft),
  };
}

export function campaignValues(draft: CampaignDraft, original: Campaign | null): Record<string, Json> {
  const values = fullValues(draft);
  if (!original) return values;
  const before = fullValues(campaignToDraft(original));
  const changed: Record<string, Json> = Object.fromEntries(
    Object.entries(values).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key])),
  );
  if (draft.status !== original.status) changed.status = draft.status;
  return changed;
}

const FIELD_BY_REASON: Readonly<Record<string, CampaignField>> = {
  campaign_name_required: 'name',
  pipeline_required: 'pipeline_id',
  pipeline_not_found: 'pipeline_id',
  pipeline_kind_mismatch: 'pipeline_id',
  sender_identity_required: 'sender_identity_id',
  sender_identity_not_found: 'sender_identity_id',
  scrape_profile_not_found: 'scrape_profile_id',
  invalid_send_mode: 'default_send_mode',
  invalid_campaign_status: 'status',
};

export function fieldOfServerError(error: CrmError | null, draft: CampaignDraft): CampaignField | null {
  if (!error) return null;
  if (error.reason === 'unknown_campaign_stage') return STAGE_SETTINGS.find((key) => draft[key] === error.details) ?? null;
  return FIELD_BY_REASON[error.reason] ?? null;
}

export function withoutUnknownStages(draft: CampaignDraft, stageKeys: readonly string[]): CampaignDraft {
  const unknown = STAGE_SETTINGS.filter((key) => draft[key] && !stageKeys.includes(draft[key]));
  return unknown.length ? { ...draft, ...Object.fromEntries(unknown.map((key) => [key, ''])) } : draft;
}
