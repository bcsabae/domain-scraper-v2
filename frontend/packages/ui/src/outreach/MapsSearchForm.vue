<script setup lang="ts">
import { computed, ref } from 'vue';
import { isKnown, useMapsSearch } from '@crm/vue';
import Badge from '../primitives/Badge.vue';
import Button from '../primitives/Button.vue';
import Input from '../primitives/Input.vue';
import StateView from '../parts/StateView.vue';
import ActionError from '../parts/ActionError.vue';
import StatusChip from '../parts/StatusChip.vue';
import TruncatedNotice from '../parts/TruncatedNotice.vue';
import { jobErrorText } from '../parts/format';

const props = defineProps<{ campaignId: string | null | undefined }>();
const emit = defineEmits<{ started: [jobId: string] }>();

const maps = useMapsSearch(() => props.campaignId);
const query = ref('');
const location = ref('');
const canSearch = computed(() => !!props.campaignId && query.value.trim() !== '' && maps.allowed.value);
const jobError = computed(() => jobErrorText(maps.job.lastError.value));
const knownCount = computed(() => maps.results.value.filter((r) => isKnown(maps.known.value.get(r.company_id ?? ''))).length);

async function submit() {
  if (!canSearch.value) return;
  const jobId = await maps.search(query.value, location.value).catch(() => null);
  if (jobId) emit('started', jobId);
}
</script>

<template>
  <section class="flex flex-col gap-4" aria-label="Maps search">
    <form class="flex flex-wrap items-end gap-2" @submit.prevent="submit">
      <label class="flex min-w-48 flex-1 flex-col gap-1 text-sm">
        <span>What</span>
        <Input v-model="query" aria-label="What to search for" placeholder="e.g. bakery" />
      </label>
      <label class="flex min-w-48 flex-1 flex-col gap-1 text-sm">
        <span>Where (optional)</span>
        <Input v-model="location" aria-label="Where" placeholder="City or region" />
      </label>
      <Button type="submit" variant="primary" :disabled="!canSearch" :pending="maps.pending.value">Search</Button>
    </form>
    <p v-if="!campaignId" class="text-sm text-muted-foreground">Choose a campaign first.</p>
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
        <p class="text-sm text-muted-foreground">{{ maps.resultsTotal.value ?? maps.results.value.length }} leads added, {{ knownCount }} already known.</p>
        <ul class="flex flex-col divide-y divide-border rounded-md border border-border">
          <li v-for="lead in maps.results.value" :key="lead.id" class="flex items-center justify-between gap-3 px-3 py-2 text-sm">
            <span class="flex min-w-0 flex-col">
              <span class="truncate font-medium">{{ lead.company_name ?? '—' }}</span>
              <span class="truncate text-xs text-muted-foreground">{{ lead.domain ?? 'No website' }}</span>
            </span>
            <span class="flex flex-wrap items-center justify-end gap-1">
              <Badge
                v-if="maps.known.value.get(lead.company_id ?? '')?.existedBefore && !maps.known.value.get(lead.company_id ?? '')?.otherCampaigns.length"
                tone="warning"
              >Known company</Badge>
              <Badge
                v-for="other in maps.known.value.get(lead.company_id ?? '')?.otherCampaigns ?? []"
                :key="other.campaignId"
                tone="warning"
                :title="other.stageLabel ?? undefined"
              >Known: {{ other.campaignName ?? 'Another campaign' }}</Badge>
              <StatusChip label="Crawl" :status="lead.crawl_status" />
            </span>
          </li>
        </ul>
      </StateView>
    </div>
  </section>
</template>
