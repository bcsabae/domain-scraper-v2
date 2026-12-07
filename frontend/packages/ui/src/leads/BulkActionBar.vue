<script setup lang="ts">
import { computed, ref } from 'vue';
import { useBulkAction, useView, type PipelineStage } from '@crm/vue';
import Button from '../primitives/Button.vue';
import ActionButton from '../parts/ActionButton.vue';
import StageSelect from './StageSelect.vue';

export type BuiltInBulkAction = 'move' | 'crawl' | 'enrich';

export interface LeadRef {
  readonly id: string;
  readonly company_id: string | null;
}

const props = withDefaults(defineProps<{ selection: readonly LeadRef[]; stages: readonly PipelineStage[]; actions?: readonly BuiltInBulkAction[] }>(), {
  actions: () => ['move', 'crawl', 'enrich'],
});
const emit = defineEmits<{ clear: []; done: [] }>();

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const companyIds = computed(() => [...new Set(props.selection.flatMap((lead) => (lead.company_id ? [lead.company_id] : [])))]);
const message = ref<string | null>(null);

const targetStage = ref<string | null>(null);
const move = useBulkAction('move_stage');

async function moveSelection() {
  const stageKey = targetStage.value;
  if (!stageKey) return;
  message.value = null;
  try {
    const result = await move.run(props.selection.map((lead) => ({ p_enrollment_id: lead.id, p_stage_key: stageKey })));
    const first = result.failed[0];
    message.value = first
      ? `Moved ${plural(result.done, 'lead', 'leads')}. ${result.failed.length} failed: ${first.error.userMessage}`
      : `Moved ${plural(result.done, 'lead', 'leads')}.`;
    if (!first) emit('done');
  } catch {
    message.value = null;
  }
}

const enrichers = useView(
  'enrichers',
  {
    columns: ['id', 'name'],
    filters: [
      { column: 'enabled', op: 'eq', value: true },
      { column: 'kind', op: 'neq', value: 'maps' },
    ],
    order: [{ column: 'name' }],
    count: null,
  },
  { enabled: () => props.actions.includes('enrich') },
);
const enricherId = ref('');

function queued(count: number, what: string) {
  message.value = count === 0 ? `Nothing was queued: ${what} is already queued or up to date for these companies.` : `Queued ${plural(count, 'job', 'jobs')}.`;
  emit('done');
}
</script>

<template>
  <div class="flex flex-col gap-2 rounded-md border border-border bg-muted px-3 py-2 text-sm" role="region" aria-label="Bulk actions">
    <div class="flex flex-wrap items-center gap-3">
      <span class="font-medium">{{ plural(selection.length, 'lead', 'leads') }} selected</span>
      <Button size="sm" variant="ghost" @click="emit('clear')">Clear</Button>
      <span v-if="actions.includes('move') && move.allowed.value" class="flex items-center gap-2">
        <StageSelect v-model="targetStage" :stages="stages" label="Target stage" placeholder="Move to…" />
        <Button size="sm" :disabled="!targetStage || selection.length === 0" :pending="move.pending.value" @click="moveSelection">
          {{ move.pending.value ? `Moving ${move.processed.value + 1} of ${move.total.value}` : 'Move' }}
        </Button>
      </span>
      <ActionButton
        v-if="actions.includes('crawl')"
        action="queue_crawl"
        :args="() => ({ p_company_ids: companyIds })"
        size="sm"
        :disabled="companyIds.length === 0"
        @done="(count: number) => queued(count, 'a crawl')"
      >
        Crawl again
      </ActionButton>
      <span v-if="actions.includes('enrich') && enrichers.rows.value.length" class="flex items-center gap-2">
        <select v-model="enricherId" aria-label="Enricher" class="h-8 rounded-md border border-border bg-surface px-2 text-sm">
          <option value="">Re-run…</option>
          <option v-for="enricher in enrichers.rows.value" :key="enricher.id" :value="enricher.id">{{ enricher.name }}</option>
        </select>
        <ActionButton
          action="run_enricher"
          :args="() => ({ p_enricher_id: enricherId, p_company_ids: companyIds })"
          size="sm"
          :disabled="!enricherId || companyIds.length === 0"
          @done="(count: number) => queued(count, 'this enricher')"
        >
          Run
        </ActionButton>
      </span>
      <slot :selection="selection" :clear="() => emit('clear')" />
    </div>
    <p v-if="move.error.value" class="text-danger" role="alert">{{ move.error.value.userMessage }}</p>
    <p v-else-if="message" role="status">{{ message }}</p>
  </div>
</template>
