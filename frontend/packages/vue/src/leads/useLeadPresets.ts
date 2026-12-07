import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import type { Json } from '@crm/core';
import { useAction } from '../useAction';
import { readPresets, withoutPreset, withPreset, type LeadPreset } from './presets';
import { useCampaign } from './useCampaignStages';

export function useLeadPresets(campaignId: MaybeRefOrGetter<string | null | undefined>) {
  const campaign = useCampaign(campaignId);
  const update = useAction('update_campaign');
  const presets = computed(() => readPresets(campaign.row.value?.view));

  async function write(change: (view: Json) => Json): Promise<void> {
    const id = toValue(campaignId);
    if (!id) return;
    const latest = await campaign.refetch();
    const view = latest.data?.view ?? campaign.row.value?.view ?? {};
    await update.run({ p_id: id, p_values: { view: change(view) } });
  }

  return {
    presets,
    isLoading: campaign.isLoading,
    error: campaign.error,
    saving: update.pending,
    saveError: update.error,
    allowed: update.allowed,
    save: (preset: LeadPreset) => write((view) => withPreset(view, preset)),
    remove: (name: string) => write((view) => withoutPreset(view, name)),
  };
}
