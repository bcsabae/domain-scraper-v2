import { computed, type MaybeRefOrGetter } from 'vue';
import { PRESETS_KEY } from '../campaign/campaignView';
import { useCampaignView } from '../campaign/useCampaign';
import { readPresets, withoutPreset, withPreset, type LeadPreset } from './presets';

export function useLeadPresets(campaignId: MaybeRefOrGetter<string | null | undefined>) {
  const view = useCampaignView(campaignId);
  return {
    presets: computed(() => readPresets(view.campaign.value?.view)),
    ready: computed(() => view.campaign.value !== null),
    isLoading: view.isLoading,
    error: view.error,
    saving: view.pending,
    saveError: view.saveError,
    allowed: view.allowed,
    save: (preset: LeadPreset) => view.update(PRESETS_KEY, (current) => withPreset(current, preset)),
    remove: (name: string) => view.update(PRESETS_KEY, (current) => withoutPreset(current, name)),
  };
}
