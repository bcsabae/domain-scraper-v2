import { computed, ref, watch } from 'vue';
import { useView } from '@crm/vue';

export function useCampaignChoice() {
  const campaigns = useView('campaigns', {
    columns: ['id', 'name'],
    filters: [{ column: 'archived_at', op: 'is', value: null }],
    order: [{ column: 'created_at', ascending: false }],
    count: null,
  });
  const campaignId = ref<string | null>(null);
  watch(campaigns.rows, (rows) => {
    if (!rows.some((c) => c.id === campaignId.value)) campaignId.value = rows[0]?.id ?? null;
  });
  const options = computed(() => campaigns.rows.value.map((c) => ({ value: c.id, label: c.name ?? c.id })));
  const chosen = computed({ get: () => campaignId.value ?? '', set: (id: string) => (campaignId.value = id || null) });
  return { campaigns, campaignId, options, chosen };
}
