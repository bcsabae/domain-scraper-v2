<script setup lang="ts">
import { computed, ref } from 'vue';
import { enrichmentStates, useAction, type BoardRow } from '@crm/vue';
import ActionError from '../parts/ActionError.vue';
import StatusChip from '../parts/StatusChip.vue';
import { EMPTY_TEXT } from '../parts/fieldFormat';
import { jobErrorText, knownJobErrorText } from '../parts/format';
import { retryNotice } from './notices';

const props = defineProps<{ row: Pick<BoardRow, 'company_id' | 'latest_enrichments'> }>();

const states = computed(() => enrichmentStates(props.row));
const run = useAction('run_enricher');
const retrying = ref<string | null>(null);
const notice = ref<string | null>(null);

function retry(enricherId: string) {
  if (!props.row.company_id) return;
  retrying.value = enricherId;
  notice.value = null;
  void run.trigger({ p_enricher_id: enricherId, p_company_ids: [props.row.company_id] }).then((count) => {
    retrying.value = null;
    if (count !== null) notice.value = retryNotice(count);
  });
}
</script>

<template>
  <span v-if="states.length === 0" class="text-muted-foreground">{{ EMPTY_TEXT }}</span>
  <span v-else class="inline-flex flex-wrap items-center gap-1">
    <StatusChip
      v-for="state in states"
      :key="state.enricherId"
      :label="state.name"
      :status="state.status"
      :error="jobErrorText(state.error)"
      :detail="knownJobErrorText(state.error)"
      :retryable="!!row.company_id && run.allowed.value"
      :retrying="retrying === state.enricherId"
      @retry="retry(state.enricherId)"
    />
    <ActionError v-if="run.error.value" :error="run.error.value" />
    <span v-else-if="notice" class="text-xs text-muted-foreground" role="status">{{ notice }}</span>
  </span>
</template>
