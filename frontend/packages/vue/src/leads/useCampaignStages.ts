import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { useRow, useView } from '../useView';
import { parseStageCounts, withStartStage } from './stages';

export function useCampaign(campaignId: MaybeRefOrGetter<string | null | undefined>) {
  return useRow('campaigns', campaignId);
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

export function useCampaignStages(campaignId: MaybeRefOrGetter<string | null | undefined>) {
  const campaign = useCampaign(campaignId);
  const pipeline = usePipelineStages(() => campaign.row.value?.pipeline_id);
  return {
    campaign: campaign.row,
    stages: pipeline.stages,
    counts: computed(() => parseStageCounts(campaign.row.value?.stage_counts)),
    loaded: computed(() => campaign.row.value !== null && pipeline.loaded.value),
    isLoading: computed(() => campaign.isLoading.value || pipeline.isLoading.value),
    error: computed(() => campaign.error.value ?? pipeline.error.value),
    refetch: () => Promise.all([campaign.refetch(), pipeline.refetch()]),
  };
}
