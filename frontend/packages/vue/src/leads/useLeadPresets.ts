import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { PRESETS_KEY } from '../campaign/campaignView';
import { useCampaignView } from '../campaign/useCampaign';
import { presetsForTable, readPresets, withoutPreset, withPreset, type LeadPreset } from './presets';

export function useLeadPresets(campaignId: MaybeRefOrGetter<string | null | undefined>, table: MaybeRefOrGetter<string | null | undefined> = null) {
  const view = useCampaignView(campaignId);
  const tableId = () => toValue(table) || undefined;
  return {
    presets: computed(() => presetsForTable(readPresets(view.campaign.value?.view), tableId())),
    ready: computed(() => view.campaign.value !== null),
    isLoading: view.isLoading,
    error: view.error,
    saving: view.pending,
    saveError: view.saveError,
    allowed: view.allowed,
    save: (preset: Omit<LeadPreset, 'table'>) => {
      const id = tableId();
      return view.update(PRESETS_KEY, (current) => withPreset(current, id === undefined ? preset : { ...preset, table: id }));
    },
    remove: (preset: Pick<LeadPreset, 'name' | 'table'>) => view.update(PRESETS_KEY, (current) => withoutPreset(current, preset.name, preset.table)),
  };
}
