import { computed, ref, toValue, watch, type MaybeRefOrGetter } from 'vue';
import type { Filter, Order, ViewRow } from '@crm/core';
import { boardOrder } from '../campaign/board';
import { useCappedView } from '../useView';

export const LEAD_CURSOR_COLUMNS = ['id', 'company_id', 'company_name', 'domain', 'stage_key', 'stage_label', 'contact_id', 'outcome_reason'] as const;

export type CursorLead = Pick<ViewRow<'campaign_board'>, (typeof LEAD_CURSOR_COLUMNS)[number]>;

export interface LeadCursorOptions {
  readonly campaignId: MaybeRefOrGetter<string | null | undefined>;
  readonly filters?: MaybeRefOrGetter<readonly Filter<'campaign_board'>[]>;
  readonly order?: MaybeRefOrGetter<readonly Order<'campaign_board'>[]>;
  readonly startId?: MaybeRefOrGetter<string | null | undefined>;
  readonly enabled?: MaybeRefOrGetter<boolean>;
}

export interface CursorState {
  readonly currentId: string | null;
  readonly lastIndex: number;
}

export function cursorIndex(ids: readonly string[], state: CursorState): number {
  if (ids.length === 0) return -1;
  const found = state.currentId ? ids.indexOf(state.currentId) : -1;
  return found >= 0 ? found : Math.min(Math.max(state.lastIndex, 0), ids.length - 1);
}

export function useLeadCursor(options: LeadCursorOptions) {
  const leads = useCappedView(
    'campaign_board',
    () => ({
      columns: LEAD_CURSOR_COLUMNS,
      filters: [{ column: 'campaign_id', op: 'eq', value: toValue(options.campaignId) }, ...(toValue(options.filters) ?? [])],
      order: toValue(options.order) ?? boardOrder(null),
    }),
    { enabled: () => !!toValue(options.campaignId) && (toValue(options.enabled) ?? true) },
  );
  const state = ref<CursorState>({ currentId: toValue(options.startId) ?? null, lastIndex: 0 });
  const ids = computed(() => leads.rows.value.map((r) => r.id));
  const index = computed(() => cursorIndex(ids.value, state.value));
  const current = computed<CursorLead | null>(() => leads.rows.value[index.value] ?? null);

  watch(
    () => toValue(options.startId),
    (id) => {
      if (id) state.value = { currentId: id, lastIndex: state.value.lastIndex };
    },
  );

  const goTo = (target: number) => {
    const clamped = Math.min(Math.max(target, 0), ids.value.length - 1);
    const id = ids.value[clamped];
    if (id) state.value = { currentId: id, lastIndex: clamped };
  };

  const beforeOutcome = (leadId: string) => {
    const position = ids.value.indexOf(leadId);
    const successor = position < 0 ? null : (ids.value[position + 1] ?? ids.value[position - 1] ?? null);
    return () => {
      const target = successor ? ids.value.indexOf(successor) : -1;
      if (target >= 0) goTo(target);
      else state.value = { currentId: null, lastIndex: Math.max(position, 0) };
    };
  };

  watch(index, (value) => {
    if (value >= 0 && state.value.lastIndex !== value) state.value = { currentId: ids.value[value] ?? null, lastIndex: value };
  });

  return {
    leads: leads.rows,
    isLoading: leads.isLoading,
    error: leads.error,
    refetch: leads.refetch,
    current,
    index,
    count: computed(() => ids.value.length),
    total: leads.total,
    truncated: leads.truncated,
    hasNext: computed(() => index.value >= 0 && index.value < ids.value.length - 1),
    hasPrevious: computed(() => index.value > 0),
    next: () => goTo(index.value + 1),
    previous: () => goTo(index.value - 1),
    goTo,
    beforeOutcome,
  };
}
