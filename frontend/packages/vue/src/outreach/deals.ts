import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import type { ViewRow } from '@crm/core';
import { combineReads } from '../combineReads';
import { usePipelineStages, type PipelineStage } from '../pipeline';
import { useCappedView } from '../useView';

export const DEAL_COLUMNS = ['id', 'name', 'company_id', 'company_name', 'stage_key', 'stage_label', 'value', 'currency', 'expected_close', 'pipeline_id'] as const;

export type DealCard = Pick<ViewRow<'deal_board'>, (typeof DEAL_COLUMNS)[number]>;
export type DealStage = Pick<PipelineStage, 'id' | 'key' | 'label' | 'kind' | 'position'>;

export interface DealTotal {
  readonly currency: string | null;
  readonly value: number;
}

export interface DealColumn {
  readonly stage: DealStage;
  readonly deals: readonly DealCard[];
  readonly totals: readonly DealTotal[];
}

export function dealTotals(deals: readonly Pick<DealCard, 'value' | 'currency'>[]): DealTotal[] {
  const sums = new Map<string | null, number>();
  for (const deal of deals) {
    if (deal.value === null) continue;
    sums.set(deal.currency, (sums.get(deal.currency) ?? 0) + deal.value);
  }
  return [...sums].map(([currency, value]) => ({ currency, value }));
}

export function dealColumns(stages: readonly DealStage[], deals: readonly DealCard[]): DealColumn[] {
  return [...stages]
    .filter((s) => s.kind === 'open')
    .sort((a, b) => a.position - b.position)
    .map((stage) => {
      const inStage = deals.filter((d) => d.stage_key === stage.key);
      return { stage, deals: inStage, totals: dealTotals(inStage) };
    });
}

export function useDealBoard(pipelineId: MaybeRefOrGetter<string | null | undefined>) {
  const stages = usePipelineStages(pipelineId);
  const deals = useCappedView(
    'deal_board',
    () => ({
      columns: DEAL_COLUMNS,
      filters: [
        { column: 'pipeline_id', op: 'eq', value: toValue(pipelineId) },
        { column: 'closed_at', op: 'is', value: null },
      ],
      order: [{ column: 'stage_position' }, { column: 'expected_close', nullsFirst: false }, { column: 'name' }],
    }),
    { enabled: () => !!toValue(pipelineId) },
  );
  const columns = computed(() => dealColumns(stages.stages.value, deals.rows.value));
  return {
    columns,
    openStages: computed(() => columns.value.map((c) => c.stage)),
    isEmpty: computed(() => deals.rows.value.length === 0),
    truncated: deals.truncated,
    total: deals.total,
    shown: computed(() => deals.rows.value.length),
    ...combineReads(stages, deals),
  };
}
