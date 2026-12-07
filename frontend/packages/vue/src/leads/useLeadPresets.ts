import { computed, ref, toValue, type MaybeRefOrGetter } from 'vue';
import { CrmError, toCrmError, type Json } from '@crm/core';
import { useAction } from '../useAction';
import { readPresets, withoutPreset, withPreset, type LeadPreset } from './presets';
import { useCampaign } from './useCampaignStages';

export function useLeadPresets(campaignId: MaybeRefOrGetter<string | null | undefined>) {
  const campaign = useCampaign(campaignId);
  const update = useAction('update_campaign');
  const readFailure = ref<CrmError | null>(null);
  const presets = computed(() => readPresets(campaign.row.value?.view));

  async function latestView(id: string): Promise<Json> {
    const latest = await campaign.refetch();
    if (latest.error) throw toCrmError(latest.error);
    if (!latest.data) throw new CrmError('not_found', 'client', 'campaign_not_found', id);
    return latest.data.view;
  }

  async function write(change: (view: Json) => Json): Promise<void> {
    const id = toValue(campaignId);
    if (!id) throw new CrmError('invalid', 'client', 'campaign_required');
    readFailure.value = null;
    update.reset();
    let view: Json;
    try {
      view = await latestView(id);
    } catch (error) {
      readFailure.value = toCrmError(error);
      throw readFailure.value;
    }
    await update.run({ p_id: id, p_values: { view: change(view) } });
  }

  return {
    presets,
    ready: computed(() => campaign.row.value !== null),
    isLoading: campaign.isLoading,
    error: campaign.error,
    saving: update.pending,
    saveError: computed(() => readFailure.value ?? update.error.value),
    allowed: update.allowed,
    save: (preset: LeadPreset) => write((view) => withPreset(view, preset)),
    remove: (name: string) => write((view) => withoutPreset(view, name)),
  };
}
