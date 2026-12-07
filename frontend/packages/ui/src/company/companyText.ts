import { asObject, asText, type Json, type JsonObject } from '@crm/core';
import type { TimelineRow } from '@crm/vue';
import { BUILT_IN_COMPANY_FIELD_LABELS } from '../parts/companyFieldLabels';
import { sourceLabel } from '../parts/fieldFormat';

export const TIMELINE_ACTORS: Readonly<Record<string, string>> = { enricher: 'Automatic', system: 'Schedule' };

export const UNKNOWN_TEAMMATE = 'A teammate';

const BUILT_IN_CONTACT_FIELD_LABELS: Readonly<Record<string, string>> = {
  full_name: 'Name',
  role: 'Role',
  email: 'Email',
  phone_e164: 'Phone',
};

const BUILT_IN_FIELD_LABELS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  company: BUILT_IN_COMPANY_FIELD_LABELS,
  contact: BUILT_IN_CONTACT_FIELD_LABELS,
};

export interface TimelineLabelLookup {
  readonly stageLabel: (key: string, campaignId?: string | null) => string | null;
  readonly fieldLabel: (key: string, entity?: string | null) => string | null;
}

export const KEYS_AS_LABELS: TimelineLabelLookup = { stageLabel: () => null, fieldLabel: () => null };

interface Labels {
  readonly stage: (key: string, payload: JsonObject) => string;
  readonly field: (key: string, payload: JsonObject) => string;
}

function labelsFrom(lookup: TimelineLabelLookup): Labels {
  return {
    stage: (key, payload) => lookup.stageLabel(key, asText(payload.campaign_id)) ?? key,
    field: (key, payload) => {
      const entity = asText(payload.entity);
      return lookup.fieldLabel(key, entity) ?? BUILT_IN_FIELD_LABELS[entity ?? 'company']?.[key] ?? key;
    },
  };
}

function stageMove(payload: JsonObject, labels: Labels): string {
  const from = asText(payload.from_stage_key);
  const to = asText(payload.to_stage_key);
  const toText = to ? labels.stage(to, payload) : 'another stage';
  const reason = asText(payload.reason);
  return `${from ? `Moved from ${labels.stage(from, payload)} to ${toText}` : `Moved to ${toText}`}${reason ? ` (${reason})` : ''}`;
}

function changedFields(payload: JsonObject, labels: Labels): string {
  const keys = Object.keys(asObject(payload.changes));
  const source = asText(payload.source);
  return `Changed ${keys.length ? keys.map((key) => labels.field(key, payload)).join(', ') : 'fields'}${source ? ` (${sourceLabel(source)})` : ''}`;
}

function addedToCampaign(payload: JsonObject, labels: Labels): string {
  const stage = asText(payload.stage_key);
  return `Added to a campaign${stage ? ` in ${labels.stage(stage, payload)}` : ''}`;
}

const SUMMARIES: Readonly<Record<string, (payload: JsonObject, labels: Labels) => string>> = {
  note: (p) => asText(p.text) ?? 'Note',
  'company.created': (p) => `Company added${asText(p.source) ? ` from ${asText(p.source)}` : ''}`,
  'company.merged': () => 'Another company was merged into this one',
  'contact.picked': () => 'Contact picked',
  'fields.changed': changedFields,
  'enrollment.created': addedToCampaign,
  'enrollment.stage_changed': stageMove,
  'message.drafted': () => 'Email drafted',
  'message.sent': (p) => (p.delivery === 'gmail_draft' ? 'Email sent from the mailbox' : 'Email sent'),
  'message.received': () => 'Reply received',
  'task.due': (p) => `Task due${asText(p.kind) ? `: ${asText(p.kind)}` : ''}`,
  'deal.created': () => 'Deal created',
  'deal.stage_changed': stageMove,
  'deal.closed': (p) => `${p.won === true ? 'Deal won' : 'Deal lost'}${asText(p.reason) ? ` (${asText(p.reason)})` : ''}`,
  'crawl.finished': (p) => `Website crawled${asText(p.status) ? `: ${asText(p.status)}` : ''}`,
  'job.dead': () => 'A background job gave up',
};

export function timelineSummary(row: Pick<TimelineRow, 'type'> & { readonly payload: Json }, lookup: TimelineLabelLookup = KEYS_AS_LABELS): string {
  const summary = SUMMARIES[row.type];
  return summary ? summary(asObject(row.payload), labelsFrom(lookup)) : row.type;
}

export function timelineAuthor(
  row: Pick<TimelineRow, 'actor_kind' | 'actor_user_id'>,
  memberEmail: (userId: string | null | undefined) => string | null,
): string {
  if (row.actor_kind === 'user') return memberEmail(row.actor_user_id) ?? UNKNOWN_TEAMMATE;
  return TIMELINE_ACTORS[row.actor_kind] ?? row.actor_kind;
}
