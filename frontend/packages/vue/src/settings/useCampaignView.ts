import { computed, ref, toValue, type MaybeRefOrGetter } from 'vue';
import { CrmError, toCrmError, type Json } from '@crm/core';
import { useAction } from '../useAction';
import { useCampaign } from '../leads/useCampaignStages';

type ViewObject = { [key: string]: Json | undefined };

const isObject = (value: Json | undefined): value is ViewObject => typeof value === 'object' && value !== null && !Array.isArray(value);

export function useCampaignViewKey(campaignId: MaybeRefOrGetter<string | null | undefined>) {
  const campaign = useCampaign(campaignId);
  const update = useAction('update_campaign');
  const readFailure = ref<CrmError | null>(null);

  async function freshView(id: string): Promise<ViewObject> {
    const latest = await campaign.refetch();
    if (latest.error) throw toCrmError(latest.error);
    if (!latest.data) throw new CrmError('not_found', 'P0002', 'campaign_not_found', id);
    if (!isObject(latest.data.view)) throw new CrmError('invalid', 'client', 'campaign_view_not_object', id);
    return latest.data.view;
  }

  async function write(key: string, value: Json): Promise<void> {
    const id = toValue(campaignId);
    if (!id) throw new CrmError('invalid', 'client', 'campaign_required');
    readFailure.value = null;
    update.reset();
    let view: ViewObject;
    try {
      view = await freshView(id);
    } catch (error) {
      readFailure.value = toCrmError(error);
      throw readFailure.value;
    }
    await update.run({ p_id: id, p_values: { view: { ...view, [key]: value } as Json } });
  }

  return {
    campaign: campaign.row,
    isLoading: campaign.isLoading,
    error: campaign.error,
    pending: update.pending,
    saveError: computed(() => readFailure.value ?? update.error.value),
    allowed: update.allowed,
    write,
  };
}
