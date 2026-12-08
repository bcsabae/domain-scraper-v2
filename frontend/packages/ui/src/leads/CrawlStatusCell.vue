<script setup lang="ts">
import { computed, ref } from 'vue';
import { crawlState, useAction, type BoardRow } from '@crm/vue';
import Badge from '../primitives/Badge.vue';
import ActionError from '../parts/ActionError.vue';
import StatusChip from '../parts/StatusChip.vue';
import { jobErrorText, knownJobErrorText } from '../parts/format';
import { retryNotice } from './notices';

const props = defineProps<{ row: Pick<BoardRow, 'company_id' | 'crawl_status' | 'crawl_error' | 'crawl_finished_at' | 'latest_jobs'> & Partial<Pick<BoardRow, 'domain'>> }>();

const state = computed(() => crawlState(props.row));
const noWebsite = computed(() => props.row.domain === null && !state.value.status);
const queue = useAction('queue_crawl');
const notice = ref<string | null>(null);

function retry() {
  if (!props.row.company_id) return;
  notice.value = null;
  void queue.trigger({ p_company_ids: [props.row.company_id] }).then((count) => {
    if (count !== null) notice.value = retryNotice(count);
  });
}
</script>

<template>
  <Badge v-if="noWebsite">No website</Badge>
  <span v-else class="inline-flex flex-col gap-1">
    <StatusChip
      label="Crawl"
      :show-label="false"
      :status="state.status"
      :error="jobErrorText(state.error)"
      :detail="knownJobErrorText(state.error)"
      :retryable="!!row.company_id && queue.allowed.value"
      :retrying="queue.pending.value"
      @retry="retry"
    />
    <ActionError v-if="queue.error.value" :error="queue.error.value" />
    <span v-else-if="notice" class="text-xs text-muted-foreground" role="status">{{ notice }}</span>
  </span>
</template>
