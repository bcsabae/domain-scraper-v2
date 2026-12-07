import { toValue, type MaybeRefOrGetter } from 'vue';
import type { Json, ViewRow } from '@crm/core';
import { usePagedView } from '../useView';
import { asObject, asText } from './json';

export const TIMELINE_COLUMNS = ['id', 'type', 'payload', 'actor_kind', 'created_at', 'company_id', 'enrollment_id', 'deal_id'] as const;

export type TimelineRow = Pick<ViewRow<'timeline'>, (typeof TIMELINE_COLUMNS)[number]>;

export type TimelineSubject = 'company_id' | 'enrollment_id' | 'deal_id' | 'contact_id';

export function useTimeline(
  subject: MaybeRefOrGetter<TimelineSubject>,
  id: MaybeRefOrGetter<string | null | undefined>,
  options: { readonly pageSize?: MaybeRefOrGetter<number> } = {},
) {
  return usePagedView(
    'timeline',
    () => ({
      columns: TIMELINE_COLUMNS,
      filters: [{ column: toValue(subject), op: 'eq', value: toValue(id) }],
      order: [{ column: 'created_at', ascending: false }, { column: 'id', ascending: false }],
    }),
    { enabled: () => !!toValue(id), pageSize: options.pageSize ?? 50 },
  );
}

function stageMove(payload: { readonly [key: string]: Json | undefined }): string {
  const from = asText(payload.from_stage_key);
  const to = asText(payload.to_stage_key) ?? 'another stage';
  const reason = asText(payload.reason);
  return `${from ? `Moved from ${from} to ${to}` : `Moved to ${to}`}${reason ? ` (${reason})` : ''}`;
}

function changedFields(payload: { readonly [key: string]: Json | undefined }): string {
  const keys = Object.keys(asObject(payload.changes));
  const source = asText(payload.source);
  return `Changed ${keys.length ? keys.join(', ') : 'fields'}${source ? ` (${source})` : ''}`;
}

const SUMMARIES: Readonly<Record<string, (payload: { readonly [key: string]: Json | undefined }) => string>> = {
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
  'job.dead': (p) => `A background job gave up${asText(p.last_error) ? `: ${asText(p.last_error)}` : ''}`,
};

export function timelineSummary(row: Pick<TimelineRow, 'type' | 'payload'>): string {
  const summary = SUMMARIES[row.type];
  return summary ? summary(asObject(row.payload)) : row.type;
}
