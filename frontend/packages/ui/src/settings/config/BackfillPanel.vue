<script setup lang="ts">
import { computed, ref } from 'vue';
import { useBackfillJobs } from '@crm/vue';
import ActionButton from '../../parts/ActionButton.vue';
import StatusChip from '../../parts/StatusChip.vue';
import { jobErrorText } from '../../parts/format';

const props = defineProps<{ signalId: string }>();

const queued = ref<number | null>(null);
const jobs = useBackfillJobs(() => props.signalId);
const counts = computed(() => {
  const byStatus = new Map<string, number>();
  for (const job of jobs.rows.value) byStatus.set(job.status, (byStatus.get(job.status) ?? 0) + 1);
  return [...byStatus.entries()];
});
const failures = computed(() => [...new Set(jobs.rows.value.flatMap((job) => (job.last_error ? [jobErrorText(job.last_error)] : [])))].slice(0, 5));
</script>

<template>
  <div class="flex flex-col gap-2 rounded-md border border-border p-3 text-sm">
    <div class="flex items-center justify-between gap-3">
      <div>
        <p class="font-medium">Backfill</p>
        <p class="text-muted-foreground">Runs this signal over every website's latest stored crawl, without crawling again.</p>
      </div>
      <ActionButton action="backfill_signal" :args="{ p_signal_id: signalId }" @done="(count) => (queued = count)">Backfill</ActionButton>
    </div>
    <p v-if="queued !== null" role="status">{{ queued === 0 ? 'Nothing to backfill: no stored crawls, or a backfill is already queued.' : `Queued ${queued} backfill jobs.` }}</p>
    <div v-if="counts.length" class="flex flex-wrap items-center gap-2" aria-label="Backfill jobs">
      <span class="text-muted-foreground">Latest jobs:</span>
      <span v-for="[status, count] in counts" :key="status" class="inline-flex items-center gap-1">
        <StatusChip :status="status" />
        <span>{{ count }}</span>
      </span>
    </div>
    <ul v-if="failures.length" class="text-xs text-danger">
      <li v-for="failure in failures" :key="failure ?? ''">{{ failure }}</li>
    </ul>
  </div>
</template>
