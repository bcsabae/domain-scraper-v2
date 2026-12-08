<script setup lang="ts">
import { computed, ref } from 'vue';
import { isKnown, mapAreaLocation, useMapArea, useMapsSearch, type MapArea, type MapsResult } from '@crm/vue';
import Button from '../primitives/Button.vue';
import Input from '../primitives/Input.vue';
import StateView from '../parts/StateView.vue';
import ActionError from '../parts/ActionError.vue';
import StatusChip from '../parts/StatusChip.vue';
import KnownCampaignBadges from './KnownCampaignBadges.vue';
import MapAreaPicker from './MapAreaPicker.vue';
import TruncatedNotice from '../parts/TruncatedNotice.vue';
import { jobErrorText } from '../parts/format';

const props = withDefaults(defineProps<{ campaignId: string | null | undefined; disabled?: boolean; defaultArea?: MapArea }>(), {
  disabled: false,
  defaultArea: undefined,
});
const emit = defineEmits<{ started: [jobId: string] }>();

const maps = useMapsSearch(() => props.campaignId);
const query = ref('');
const area = useMapArea({ fallback: props.defaultArea });
const showKnown = ref(false);
const canSearch = computed(() => !props.disabled && !!props.campaignId && query.value.trim() !== '' && maps.allowed.value);
const jobError = computed(() => jobErrorText(maps.job.lastError.value));
const knownFor = (lead: MapsResult) => maps.known.value.get(lead.company_id ?? '');
const knownCount = computed(() => maps.results.value.filter((lead) => isKnown(knownFor(lead))).length);
const shown = computed(() => (showKnown.value ? maps.results.value : maps.results.value.filter((lead) => !isKnown(knownFor(lead)))));
const knownText = computed(() => {
  const hidden = knownCount.value > 0 && !showKnown.value ? ' (hidden)' : '';
  if (maps.resultsTruncated.value) return `${knownCount.value} of the shown leads are already in the system${hidden}.`;
  return `${maps.results.value.length} leads added, ${knownCount.value} already in the system${hidden}.`;
});

async function submit() {
  if (!canSearch.value) return;
  const jobId = await maps.search(query.value, mapAreaLocation(area.value)).catch(() => null);
  if (jobId) emit('started', jobId);
}
</script>

<template>
  <section class="flex flex-col gap-4" aria-label="Maps search">
    <form class="flex flex-wrap items-end gap-2" @submit.prevent="submit">
      <label class="flex min-w-48 flex-1 flex-col gap-1 text-sm">
        <span>What</span>
        <Input v-model="query" aria-label="What to search for" placeholder="e.g. bakery" :disabled="disabled" />
      </label>
      <Button type="submit" variant="primary" :disabled="!canSearch" :pending="maps.pending.value">Search</Button>
    </form>
    <div class="flex flex-col gap-1">
      <MapAreaPicker v-model="area" />
      <p class="text-xs text-muted-foreground">The search covers the area around the map's center. Zoom in for a smaller area, out for a wider one.</p>
    </div>
    <p v-if="!campaignId && !disabled" class="text-sm text-muted-foreground">Choose a campaign first.</p>
    <ActionError :error="maps.error.value" variant="block" />
    <div v-if="maps.jobId.value" class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center gap-2 text-sm">
        <StatusChip label="Search" :status="maps.job.status.value ?? 'queued'" :error="jobError" />
        <span v-if="jobError && !maps.job.finished.value" class="text-xs text-muted-foreground">Last attempt: {{ jobError }}</span>
        <span v-if="maps.job.failed.value && jobError" class="text-xs text-danger" role="alert">{{ jobError }}</span>
      </div>
      <StateView
        v-if="maps.job.finished.value && !maps.job.failed.value"
        :loading="maps.resultsLoading.value"
        :error="maps.resultsError.value"
        :empty="maps.results.value.length === 0"
        empty-text="The search added no new leads to this campaign."
      >
        <TruncatedNotice v-if="maps.resultsTruncated.value" :shown="maps.results.value.length" :total="maps.resultsTotal.value" noun="added leads" />
        <p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span>{{ knownText }}</span>
          <button v-if="knownCount > 0" type="button" class="font-medium text-foreground underline" @click="showKnown = !showKnown">
            {{ showKnown ? 'Hide them' : 'Show them' }}
          </button>
        </p>
        <ul v-if="shown.length > 0" class="flex flex-col divide-y divide-border rounded-md border border-border">
          <li v-for="lead in shown" :key="lead.id" class="flex items-center justify-between gap-3 px-3 py-2 text-sm">
            <span class="flex min-w-0 flex-col">
              <span class="truncate font-medium">{{ lead.company_name ?? '—' }}</span>
              <span class="truncate text-xs text-muted-foreground">{{ lead.domain ?? 'No website' }}</span>
            </span>
            <span class="flex flex-wrap items-center justify-end gap-1">
              <KnownCampaignBadges
                :other-campaigns="knownFor(lead)?.otherCampaigns ?? []"
                :known="!!knownFor(lead)?.existedBefore"
              />
              <StatusChip label="Crawl" :status="lead.crawl_status" />
            </span>
          </li>
        </ul>
      </StateView>
    </div>
  </section>
</template>
