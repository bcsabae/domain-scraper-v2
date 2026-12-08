<script setup lang="ts">
import { computed } from 'vue';
import { MAPS_SOURCE, PASTED_SOURCE, useCampaign, useEnrichers, useView } from '@crm/vue';
import { formatNumber, MapsSearchForm } from '@crm/ui';
import { campaignRoute, ROUTES } from '../../layout/navigation';
import PasteDomains from './PasteDomains.vue';
import { DEFAULT_SEARCH_AREA } from './searchArea';

const props = defineProps<{ campaignId: string }>();

const campaign = useCampaign(() => props.campaignId);
const closed = computed(() => !!campaign.row.value && (campaign.row.value.status === 'finished' || !!campaign.row.value.archived_at));
const enrichers = useEnrichers();
const mapsReady = computed(() => enrichers.rows.value.some((e) => e.kind === 'maps' && e.enabled));

const countFrom = (source: string) =>
  useView('campaign_board', () => ({
    columns: ['id'] as const,
    filters: [
      { column: 'campaign_id', op: 'eq', value: props.campaignId },
      { column: 'source', op: 'eq', value: source },
    ],
    page: { index: 0, size: 1 },
    count: 'exact',
  }));
const fromMaps = countFrom(MAPS_SOURCE);
const pasted = countFrom(PASTED_SOURCE);
const summary = computed(() => {
  const total = campaign.row.value?.enrolled_count;
  if (total === null || total === undefined) return null;
  return `In this campaign: ${formatNumber(total)} companies · ${formatNumber(fromMaps.total.value ?? 0)} from Maps · ${formatNumber(pasted.total.value ?? 0)} pasted`;
});
</script>

<template>
  <p v-if="closed" class="mb-4 rounded-md bg-warning/18 px-3 py-2 text-sm" role="note">
    This campaign is finished, so no companies can be added.
    <RouterLink :to="campaignRoute(campaignId, ROUTES.campaignSetup)" class="font-medium underline">Reopen it on the Setup tab</RouterLink>
    to add more.
  </p>
  <p v-if="summary" class="mb-4 text-sm font-medium">{{ summary }}</p>
  <div class="flex flex-wrap items-start gap-6">
    <section aria-label="Search Google Maps" class="flex min-w-0 flex-[2_1_32rem] flex-col gap-3 rounded-md border border-border bg-surface p-5">
      <div>
        <h2 class="text-base font-semibold">Search Google Maps</h2>
        <p class="mt-1 text-sm text-muted-foreground">Every result is added to this campaign; those with a website are crawled by themselves. Companies already in the system are hidden from the results list.</p>
      </div>
      <p v-if="!enrichers.isLoading.value && !enrichers.error.value && !mapsReady" class="rounded-md bg-muted px-3 py-2 text-sm" role="note">
        Maps search is not set up for this workspace yet, so searching is off. Pasting domains works.
      </p>
      <MapsSearchForm :campaign-id="campaignId" :disabled="closed || !mapsReady" :default-area="DEFAULT_SEARCH_AREA" />
    </section>
    <PasteDomains class="min-w-0 flex-[1_1_20rem]" :campaign-id="campaignId" :closed="closed" />
  </div>
</template>
