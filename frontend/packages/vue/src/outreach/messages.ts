import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { asObject, fetchView, type Filter, type Order, type ViewRow } from '@crm/core';
import { useCrmQuery } from '../useCrmQuery';
import { useLatestJobs } from '../useLatestJobs';
import { useCappedView, usePagedView, type PagedSpec } from '../useView';

export const MESSAGE_STATES = ['drafts', 'follow_ups', 'queued', 'sent', 'replies', 'failed'] as const;

export type MessageState = (typeof MESSAGE_STATES)[number];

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
  'template_id',
] as const;

export type MessageRow = Pick<ViewRow<'inbox'>, (typeof MESSAGE_COLUMNS)[number]>;

export interface StateQuery {
  readonly filters: readonly Filter<'inbox'>[];
  readonly anyOf?: readonly Filter<'inbox'>[];
  readonly order: readonly Order<'inbox'>[];
}

export function messageStateQuery(state: MessageState, followUpStepIds: readonly string[]): StateQuery {
  const outgoing: Filter<'inbox'> = { column: 'direction', op: 'eq', value: 'out' };
  const oldestFirst: Order<'inbox'>[] = [{ column: 'created_at' }];
  switch (state) {
    case 'drafts':
      return {
        filters: [outgoing, { column: 'status', op: 'eq', value: 'draft' }],
        ...(followUpStepIds.length
          ? {
              anyOf: [
                { column: 'step_id', op: 'is', value: null },
                { column: 'step_id', op: 'not_in', value: [...followUpStepIds] },
              ],
            }
          : {}),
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

function useFollowUpSteps(campaignId: MaybeRefOrGetter<string | null | undefined>) {
  const steps = useCappedView('sequence_steps', () => ({
    columns: ['id', 'campaign_id', 'position'] as const,
    filters: [
      { column: 'channel', op: 'eq', value: 'email' },
      ...(toValue(campaignId) ? [{ column: 'campaign_id', op: 'eq', value: toValue(campaignId) } as const] : []),
    ],
  }));
  return {
    steps,
    ids: computed(() => followUpStepIds(steps.rows.value)),
    ready: computed(() => !steps.isLoading.value),
  };
}

function hasNoFollowUpSteps(state: MessageState, followUps: readonly string[]): boolean {
  return state === 'follow_ups' && followUps.length === 0;
}

function inboxSpec(state: MessageState, followUps: readonly string[], campaignId: string | null | undefined): PagedSpec<'inbox', (typeof MESSAGE_COLUMNS)[number]> {
  const query = messageStateQuery(state, followUps);
  return {
    columns: MESSAGE_COLUMNS,
    filters: [...query.filters, ...(campaignId ? [{ column: 'campaign_id', op: 'eq', value: campaignId } as const] : [])],
    ...(query.anyOf ? { anyOf: query.anyOf } : {}),
    order: query.order,
  };
}

export function useMessageQueue(
  state: MaybeRefOrGetter<MessageState>,
  campaignId: MaybeRefOrGetter<string | null | undefined> = null,
  options: { readonly pageSize?: MaybeRefOrGetter<number> } = {},
) {
  const followUps = useFollowUpSteps(campaignId);
  const messages = usePagedView('inbox', () => inboxSpec(toValue(state), followUps.ids.value, toValue(campaignId)), {
    enabled: () => followUps.ready.value && !hasNoFollowUpSteps(toValue(state), followUps.ids.value),
    ...(options.pageSize === undefined ? {} : { pageSize: options.pageSize }),
  });
  const noFollowUpSteps = computed(() => followUps.ready.value && hasNoFollowUpSteps(toValue(state), followUps.ids.value));
  return {
    ...messages,
    rows: computed(() => (noFollowUpSteps.value ? [] : messages.rows.value)),
    isLoading: computed(() => followUps.steps.isLoading.value || (!noFollowUpSteps.value && messages.isLoading.value)),
    error: computed(() => followUps.steps.error.value ?? messages.error.value),
    stepsTruncated: followUps.steps.truncated,
    stepTotal: followUps.steps.total,
  };
}

export type MessageCounts = Readonly<Record<MessageState, number | null>>;

export function useMessageCounts(campaignId: MaybeRefOrGetter<string | null | undefined> = null) {
  const followUps = useFollowUpSteps(campaignId);
  const query = useCrmQuery({
    key: () => ['message-counts', toValue(campaignId) ?? null, followUps.ids.value],
    fn: async ({ client }) => {
      const totals = await Promise.all(
        MESSAGE_STATES.map(async (state) => {
          if (hasNoFollowUpSteps(state, followUps.ids.value)) return [state, 0] as const;
          const { columns: _columns, order: _order, ...spec } = inboxSpec(state, followUps.ids.value, toValue(campaignId));
          const page = await fetchView(client, { ...spec, view: 'inbox', columns: ['id'], page: { index: 0, size: 1 }, count: 'exact' });
          return [state, page.total] as const;
        }),
      );
      return Object.fromEntries(totals) as MessageCounts;
    },
    invalidatedBy: ['inbox', 'sequence_steps'],
    enabled: followUps.ready,
  });
  return {
    counts: computed<MessageCounts | null>(() => query.data.value ?? null),
    error: query.error,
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

export type ApproveKind = 'no_campaign' | 'draft' | 'send_now' | 'send_later' | 'unknown';

export interface ApproveMode {
  readonly kind: ApproveKind;
  readonly sends: boolean;
  readonly delayMinutes: number;
}

type CampaignSendMode = Pick<ViewRow<'campaigns'>, 'default_send_mode' | 'settings'>;

export function approveMode(campaign: CampaignSendMode | null | undefined, hasCampaign = false): ApproveMode {
  if (!campaign) return hasCampaign ? { kind: 'unknown', sends: true, delayMinutes: 0 } : { kind: 'no_campaign', sends: false, delayMinutes: 0 };
  if (campaign.default_send_mode !== 'scheduled') return { kind: 'draft', sends: false, delayMinutes: 0 };
  const delay = asObject(campaign.settings).send_delay_minutes;
  const minutes = typeof delay === 'number' && delay > 0 ? delay : 0;
  return minutes ? { kind: 'send_later', sends: true, delayMinutes: minutes } : { kind: 'send_now', sends: true, delayMinutes: 0 };
}

export function useSendJob(messageId: MaybeRefOrGetter<string | null | undefined>, options: { readonly enabled?: MaybeRefOrGetter<boolean> } = {}) {
  return useLatestJobs(
    () => [
      { column: 'kind', op: 'eq', value: 'send' },
      { column: 'payload->>message_id', op: 'eq', value: toValue(messageId) },
    ],
    { enabled: () => !!toValue(messageId) && (toValue(options.enabled) ?? true) },
  );
}

export type ScheduleProblem = 'missing' | 'past';

export type ScheduleInput = { readonly ok: true; readonly sendAt: string } | { readonly ok: false; readonly problem: ScheduleProblem };

export function parseScheduleInput(local: string, now: Date = new Date()): ScheduleInput {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local.trim());
  if (!match) return { ok: false, problem: 'missing' };
  const [year, month, day, hour, minute] = match.slice(1).map(Number) as [number, number, number, number, number];
  const date = new Date(year, month - 1, day, hour, minute);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return { ok: false, problem: 'missing' };
  if (date.getTime() <= now.getTime()) return { ok: false, problem: 'past' };
  return { ok: true, sendAt: date.toISOString() };
}

const WORKING_MORNING_HOUR = 9;

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

export function nextWorkingMorning(now: Date = new Date()): string {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, WORKING_MORNING_HOUR, 0);
  while (day.getDay() === 0 || day.getDay() === 6) day.setDate(day.getDate() + 1);
  return `${day.getFullYear()}-${twoDigits(day.getMonth() + 1)}-${twoDigits(day.getDate())}T${twoDigits(WORKING_MORNING_HOUR)}:00`;
}

export function missingPlaceholders(details: string): string[] {
  return details
    .split(',')
    .map((key) => key.trim())
    .filter((key) => key !== '');
}
