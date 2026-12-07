<script setup lang="ts">
import { computed } from 'vue';
import { crawlState, useAction, type BoardRow } from '@crm/vue';
import StatusChip from '../parts/StatusChip.vue';

const props = defineProps<{ row: Pick<BoardRow, 'company_id' | 'crawl_status' | 'crawl_error' | 'crawl_finished_at' | 'latest_jobs'> }>();

const state = computed(() => crawlState(props.row));
const queue = useAction('queue_crawl');

function retry() {
  if (props.row.company_id) queue.run({ p_company_ids: [props.row.company_id] }).catch(() => undefined);
}
</script>

<template>
  <span class="inline-flex flex-col gap-1">
    <StatusChip
      label="Crawl"
      :status="state.status"
      :error="state.error"
      :retryable="!!row.company_id && queue.allowed.value"
      :retrying="queue.pending.value"
      @retry="retry"
    />
    <span v-if="queue.error.value" class="text-xs text-danger" role="alert">{{ queue.error.value.userMessage }}</span>
  </span>
</template>
