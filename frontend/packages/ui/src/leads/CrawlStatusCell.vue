<script setup lang="ts">
import { computed, ref } from 'vue';
import { crawlState, useAction, type BoardRow } from '@crm/vue';
import StatusChip from '../parts/StatusChip.vue';
import { retryNotice } from './notices';

const props = defineProps<{ row: Pick<BoardRow, 'company_id' | 'crawl_status' | 'crawl_error' | 'crawl_finished_at' | 'latest_jobs'> }>();

const state = computed(() => crawlState(props.row));
const queue = useAction('queue_crawl');
const notice = ref<string | null>(null);

function retry() {
  if (!props.row.company_id) return;
  notice.value = null;
  queue
    .run({ p_company_ids: [props.row.company_id] })
    .then((count) => {
      notice.value = retryNotice(count);
    })
    .catch(() => undefined);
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
    <span v-else-if="notice" class="text-xs text-muted-foreground" role="status">{{ notice }}</span>
  </span>
</template>
