import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import type { ViewRow } from '@crm/core';
import { useView } from './useView';

export const STAGE_KINDS = ['open', 'won', 'lost'] as const;
export type StageKind = (typeof STAGE_KINDS)[number];

export type PipelineStage = ViewRow<'stages'> & { readonly isStart: boolean };

export const isTriageStage = (stage: PipelineStage): boolean => stage.isStart || stage.is_automatic;

export function withStartStage(rows: readonly ViewRow<'stages'>[]): PipelineStage[] {
  const sorted = [...rows].sort((a, b) => a.position - b.position);
  const start = sorted.find((stage) => stage.kind === 'open');
  return sorted.map((stage) => ({ ...stage, isStart: stage === start }));
}

export function usePipelineStages(pipelineId: MaybeRefOrGetter<string | null | undefined>) {
  const result = useView(
    'stages',
    () => ({ filters: [{ column: 'pipeline_id', op: 'eq', value: toValue(pipelineId) }], order: [{ column: 'position' }] }),
    { enabled: () => !!toValue(pipelineId) },
  );
  return {
    ...result,
    stages: computed(() => withStartStage(result.rows.value)),
    loaded: computed(() => result.total.value !== null),
  };
}
