import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { MAX_PAGE_SIZE, type ViewRow } from '@crm/core';
import { useView } from '../useView';

export const DEAL_COLUMNS = ['id', 'name', 'company_id', 'company_name', 'stage_key', 'stage_label', 'value', 'currency', 'expected_close', 'pipeline_id'] as const;

export type DealCard = Pick<ViewRow<'deal_board'>, (typeof DEAL_COLUMNS)[number]>;
export type DealStage = Pick<ViewRow<'stages'>, 'id' | 'key' | 'label' | 'kind' | 'position'>;

export interface DealColumn {
  readonly stage: DealStage;
  readonly deals: readonly DealCard[];
  readonly total: number;
}

export function dealColumns(stages: readonly DealStage[], deals: readonly DealCard[]): DealColumn[] {
  return [...stages]
    .filter((s) => s.kind === 'open')
    .sort((a, b) => a.position - b.position)
    .map((stage) => {
      const inStage = deals.filter((d) => d.stage_key === stage.key);
      return { stage, deals: inStage, total: inStage.reduce((sum, d) => sum + (d.value ?? 0), 0) };
    });
}

export function useDealBoard(pipelineId: MaybeRefOrGetter<string | null | undefined>) {
  const enabled = () => !!toValue(pipelineId);
  const stages = useView(
    'stages',
    () => ({
      columns: ['id', 'key', 'label', 'kind', 'position'] as const,
      filters: [{ column: 'pipeline_id', op: 'eq', value: toValue(pipelineId) }],
      order: [{ column: 'position' }],
      count: null,
    }),
    { enabled },
  );
  const deals = useView(
    'deal_board',
    () => ({
      columns: DEAL_COLUMNS,
      filters: [
        { column: 'pipeline_id', op: 'eq', value: toValue(pipelineId) },
        { column: 'closed_at', op: 'is', value: null },
      ],
      order: [{ column: 'stage_position' }, { column: 'expected_close', nullsFirst: false }, { column: 'name' }],
      page: { index: 0, size: MAX_PAGE_SIZE },
      count: null,
    }),
    { enabled },
  );
  const columns = computed(() => dealColumns(stages.rows.value, deals.rows.value));
  return {
    columns,
    openStages: computed(() => columns.value.map((c) => c.stage)),
    isLoading: computed(() => stages.isLoading.value || deals.isLoading.value),
    error: computed(() => stages.error.value ?? deals.error.value),
    isEmpty: computed(() => deals.rows.value.length === 0),
    refetch: () => Promise.all([stages.refetch(), deals.refetch()]),
  };
}
