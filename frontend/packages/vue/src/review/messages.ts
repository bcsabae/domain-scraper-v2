import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { MAX_PAGE_SIZE, type Filter, type Order, type ViewRow } from '@crm/core';
import { usePagedView, useView } from '../useView';
import { asObject } from './json';

export type MessageState = 'drafts' | 'queued' | 'sent' | 'follow_ups' | 'replies' | 'failed';

export const MESSAGE_STATES: readonly { readonly state: MessageState; readonly label: string }[] = [
  { state: 'drafts', label: 'Drafts' },
  { state: 'follow_ups', label: 'Follow-ups due' },
  { state: 'queued', label: 'Approved and scheduled' },
  { state: 'sent', label: 'Sent' },
  { state: 'replies', label: 'Replies' },
  { state: 'failed', label: 'Failed' },
];

export const MESSAGE_COLUMNS = [
  'id',
  'enrollment_id',
  'campaign_id',
  'company_id',
  'company_name',
  'contact_name',
  'to_email',
  'sender_email',
  'subject',
  'body',
  'status',
  'direction',
  'delivery',
  'scheduled_at',
  'sent_at',
  'created_at',
  'step_id',
] as const;

export type MessageRow = Pick<ViewRow<'inbox'>, (typeof MESSAGE_COLUMNS)[number]>;

export interface StateQuery {
  readonly filters: readonly Filter[];
  readonly or?: string;
  readonly order: readonly Order[];
}

const inList = (ids: readonly string[]) => `(${ids.join(',')})`;

export function messageStateQuery(state: MessageState, followUpStepIds: readonly string[]): StateQuery {
  const outgoing: Filter = { column: 'direction', op: 'eq', value: 'out' };
  const oldestFirst: Order[] = [{ column: 'created_at' }];
  switch (state) {
    case 'drafts':
      return {
        filters: [outgoing, { column: 'status', op: 'eq', value: 'draft' }],
        ...(followUpStepIds.length ? { or: `step_id.is.null,step_id.not.in.${inList(followUpStepIds)}` } : {}),
        order: oldestFirst,
      };
    case 'follow_ups':
      return {
        filters: [outgoing, { column: 'status', op: 'eq', value: 'draft' }, { column: 'step_id', op: 'in', value: [...followUpStepIds] }],
        order: oldestFirst,
      };
    case 'queued':
      return { filters: [outgoing, { column: 'status', op: 'in', value: ['approved', 'scheduled'] }], order: [{ column: 'scheduled_at', nullsFirst: false }, ...oldestFirst] };
    case 'sent':
      return { filters: [outgoing, { column: 'status', op: 'eq', value: 'sent' }], order: [{ column: 'sent_at', ascending: false }] };
    case 'replies':
      return { filters: [{ column: 'direction', op: 'eq', value: 'in' }], order: [{ column: 'created_at', ascending: false }] };
    case 'failed':
      return { filters: [outgoing, { column: 'status', op: 'in', value: ['failed', 'cancelled'] }], order: [{ column: 'created_at', ascending: false }] };
  }
}

type StepRow = Pick<ViewRow<'sequence_steps'>, 'id' | 'campaign_id' | 'position'>;

export function followUpStepIds(steps: readonly StepRow[]): string[] {
  const first = new Map<string, number>();
  for (const step of steps) first.set(step.campaign_id, Math.min(first.get(step.campaign_id) ?? step.position, step.position));
  return steps.filter((s) => s.position > (first.get(s.campaign_id) ?? s.position)).map((s) => s.id);
}

export function useMessageQueue(
  state: MaybeRefOrGetter<MessageState>,
  campaignId: MaybeRefOrGetter<string | null | undefined> = null,
  options: { readonly pageSize?: MaybeRefOrGetter<number> } = {},
) {
  const steps = useView('sequence_steps', () => ({
    columns: ['id', 'campaign_id', 'position'] as const,
    filters: [
      { column: 'channel', op: 'eq', value: 'email' },
      ...(toValue(campaignId) ? [{ column: 'campaign_id', op: 'eq', value: toValue(campaignId) } as const] : []),
    ],
    page: { index: 0, size: MAX_PAGE_SIZE },
    count: null,
  }));
  const followUps = computed(() => followUpStepIds(steps.rows.value));
  const stepsReady = computed(() => !steps.isLoading.value);
  const query = computed(() => messageStateQuery(toValue(state), followUps.value));
  const messages = usePagedView(
    'inbox',
    () => {
      const campaign = toValue(campaignId);
      return {
        columns: MESSAGE_COLUMNS,
        filters: [...query.value.filters, ...(campaign ? [{ column: 'campaign_id', op: 'eq', value: campaign } as const] : [])],
        ...(query.value.or ? { or: query.value.or } : {}),
        order: query.value.order,
      };
    },
    {
      enabled: () => stepsReady.value && !(toValue(state) === 'follow_ups' && followUps.value.length === 0),
      ...(options.pageSize === undefined ? {} : { pageSize: options.pageSize }),
    },
  );
  const noFollowUpSteps = computed(() => toValue(state) === 'follow_ups' && stepsReady.value && followUps.value.length === 0);
  return {
    ...messages,
    rows: computed(() => (noFollowUpSteps.value ? [] : messages.rows.value)),
    isLoading: computed(() => steps.isLoading.value || (!noFollowUpSteps.value && messages.isLoading.value)),
    error: computed(() => steps.error.value ?? messages.error.value),
  };
}

export type SendChoice = 'approve' | 'gmail_draft' | 'send_now' | 'schedule' | 'unschedule' | 'mark_sent';

const CHOICES_BY_STATUS: Readonly<Record<string, readonly SendChoice[]>> = {
  draft: ['approve', 'gmail_draft', 'send_now', 'schedule', 'mark_sent'],
  approved: ['gmail_draft', 'send_now', 'schedule', 'mark_sent'],
  scheduled: ['gmail_draft', 'send_now', 'schedule', 'unschedule', 'mark_sent'],
};

export function sendChoices(message: Pick<MessageRow, 'status' | 'direction'>): readonly SendChoice[] {
  return message.direction === 'out' ? (CHOICES_BY_STATUS[message.status] ?? []) : [];
}

export interface ApproveMode {
  readonly label: string;
  readonly sends: boolean;
  readonly delayMinutes: number;
  readonly known: boolean;
}

type CampaignSendMode = Pick<ViewRow<'campaigns'>, 'default_send_mode' | 'settings'>;

export function approveMode(campaign: CampaignSendMode | null | undefined, hasCampaign = false): ApproveMode {
  if (!campaign) return hasCampaign ? { label: 'Approve', sends: true, delayMinutes: 0, known: false } : { label: 'Approve', sends: false, delayMinutes: 0, known: true };
  if (campaign.default_send_mode !== 'scheduled') return { label: 'Approve: Gmail draft', sends: false, delayMinutes: 0, known: true };
  const delay = asObject(campaign.settings).send_delay_minutes;
  const minutes = typeof delay === 'number' && delay > 0 ? delay : 0;
  return { label: minutes ? `Approve: send in ${minutes} min` : 'Approve: send now', sends: true, delayMinutes: minutes, known: true };
}

export const SEND_JOB_COLUMNS = ['id', 'status', 'last_error', 'updated_at'] as const;

export function useSendJob(messageId: MaybeRefOrGetter<string | null | undefined>, options: { readonly enabled?: MaybeRefOrGetter<boolean> } = {}) {
  const jobs = useView(
    'jobs',
    () => ({
      columns: SEND_JOB_COLUMNS,
      filters: [
        { column: 'kind', op: 'eq', value: 'send' },
        { column: 'payload->>message_id', op: 'eq', value: toValue(messageId) },
      ],
      order: [{ column: 'created_at', ascending: false }],
      page: { index: 0, size: 1 },
      count: null,
    }),
    { enabled: () => !!toValue(messageId) && (toValue(options.enabled) ?? true) },
  );
  return { ...jobs, job: computed(() => jobs.rows.value[0] ?? null) };
}

export type ScheduleInput = { readonly ok: true; readonly sendAt: string } | { readonly ok: false; readonly reason: string };

export function parseScheduleInput(local: string, now: Date = new Date()): ScheduleInput {
  if (!local.trim()) return { ok: false, reason: 'Choose a date and time.' };
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local.trim());
  if (!match) return { ok: false, reason: 'Choose a date and time.' };
  const [year, month, day, hour, minute] = match.slice(1).map(Number) as [number, number, number, number, number];
  const date = new Date(year, month - 1, day, hour, minute);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return { ok: false, reason: 'Choose a date and time.' };
  if (date.getTime() <= now.getTime()) return { ok: false, reason: 'Choose a time in the future.' };
  return { ok: true, sendAt: date.toISOString() };
}

export function missingPlaceholders(details: string): string[] {
  return details
    .split(',')
    .map((key) => key.trim())
    .filter((key) => key !== '');
}
