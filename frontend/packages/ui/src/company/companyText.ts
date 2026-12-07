import { asObject, asText, type Json, type JsonObject } from '@crm/core';
import type { ShownField, TimelineRow } from '@crm/vue';

export const BUILT_IN_COMPANY_FIELD_LABELS: Readonly<Record<string, string>> = {
  name: 'Name',
  legal_name: 'Legal name',
  tax_no: 'Tax number',
  reg_no: 'Registration number',
  phone: 'Phone',
  address: 'Address',
};

export type LabeledField = ShownField & { readonly label: string };

export function labeledField(field: ShownField): LabeledField {
  return { ...field, label: field.label ?? BUILT_IN_COMPANY_FIELD_LABELS[field.key] ?? field.key };
}

export const TIMELINE_ACTORS: Readonly<Record<string, string>> = { user: 'You or a teammate', enricher: 'Automatic', system: 'Schedule' };

function stageMove(payload: JsonObject): string {
  const from = asText(payload.from_stage_key);
  const to = asText(payload.to_stage_key) ?? 'another stage';
  const reason = asText(payload.reason);
  return `${from ? `Moved from ${from} to ${to}` : `Moved to ${to}`}${reason ? ` (${reason})` : ''}`;
}

function changedFields(payload: JsonObject): string {
  const keys = Object.keys(asObject(payload.changes));
  const source = asText(payload.source);
  return `Changed ${keys.length ? keys.join(', ') : 'fields'}${source ? ` (${source})` : ''}`;
}

const SUMMARIES: Readonly<Record<string, (payload: JsonObject) => string>> = {
  note: (p) => asText(p.text) ?? 'Note',
  'company.created': (p) => `Company added${asText(p.source) ? ` from ${asText(p.source)}` : ''}`,
  'company.merged': () => 'Another company was merged into this one',
  'contact.picked': () => 'Contact picked',
  'fields.changed': changedFields,
  'enrollment.created': (p) => `Added to a campaign${asText(p.stage_key) ? ` in ${asText(p.stage_key)}` : ''}`,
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

export function timelineSummary(row: Pick<TimelineRow, 'type'> & { readonly payload: Json }): string {
  const summary = SUMMARIES[row.type];
  return summary ? summary(asObject(row.payload)) : row.type;
}
