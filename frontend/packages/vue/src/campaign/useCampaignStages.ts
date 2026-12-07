import { computed, type MaybeRefOrGetter } from 'vue';
import { asObject, type Json } from '@crm/core';
import { combineReads } from '../combineReads';
import { usePipelineStages } from '../pipeline';
import { useCampaign } from './useCampaign';

export function parseStageCounts(value: Json | null | undefined): Record<string, number> {
  return Object.fromEntries(Object.entries(asObject(value)).filter((entry): entry is [string, number] => typeof entry[1] === 'number'));
}

export function useCampaignStages(campaignId: MaybeRefOrGetter<string | null | undefined>) {
  const campaign = useCampaign(campaignId);
  const pipeline = usePipelineStages(() => campaign.row.value?.pipeline_id);
  return {
    campaign: campaign.row,
    stages: pipeline.stages,
    counts: computed(() => parseStageCounts(campaign.row.value?.stage_counts)),
    loaded: computed(() => campaign.row.value !== null && pipeline.loaded.value),
    ...combineReads(campaign, pipeline),
  };
}
