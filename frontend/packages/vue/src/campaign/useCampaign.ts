import { computed, ref, toValue, type MaybeRefOrGetter } from 'vue';
import { CrmError, isJsonObject, toCrmError, type Json, type JsonObject } from '@crm/core';
import { useAction } from '../useAction';
import { useRow } from '../useView';

type CampaignId = MaybeRefOrGetter<string | null | undefined>;

export function useCampaign(campaignId: CampaignId) {
  return useRow('campaigns', campaignId);
}

export function viewObject(view: Json | null | undefined, campaignId: string): JsonObject {
  if (view === null || view === undefined) return {};
  if (!isJsonObject(view)) throw new CrmError('invalid', 'client', 'campaign_view_not_object', campaignId);
  return view;
}

export function useCampaignView(campaignId: CampaignId) {
  const campaign = useCampaign(campaignId);
  const update = useAction('update_campaign');
  const readFailure = ref<CrmError | null>(null);

  async function freshView(id: string): Promise<JsonObject> {
    const latest = await campaign.refetch();
    if (latest.error) throw toCrmError(latest.error);
    if (!latest.data) throw new CrmError('not_found', 'P0002', 'campaign_not_found', id);
    return viewObject(latest.data.view, id);
  }

  async function writeWith(key: string, change: (current: Json | undefined) => Json): Promise<void> {
    const id = toValue(campaignId);
    readFailure.value = null;
    update.reset();
    let view: JsonObject;
    try {
      if (!id) throw new CrmError('invalid', 'client', 'campaign_required');
      view = await freshView(id);
    } catch (error) {
      readFailure.value = toCrmError(error);
      throw readFailure.value;
    }
    await update.run({ p_id: id, p_values: { view: { ...view, [key]: change(view[key]) } as Json } });
  }

  return {
    campaign: campaign.row,
    isLoading: campaign.isLoading,
    error: campaign.error,
    refetch: campaign.refetch,
    pending: update.pending,
    saveError: computed(() => readFailure.value ?? update.error.value),
    allowed: update.allowed,
    update: writeWith,
    write: (key: string, value: Json) => writeWith(key, () => value),
  };
}
