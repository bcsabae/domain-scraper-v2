<script setup lang="ts">
import { computed, ref } from 'vue';
import { useView, type OutcomeReason, type OutcomeReasons, type PipelineStage } from '@crm/vue';
import Button from '../primitives/Button.vue';
import Select from '../primitives/Select.vue';
import ActionButton from '../parts/ActionButton.vue';
import ActionError from '../parts/ActionError.vue';
import ReasonDialog from '../parts/ReasonDialog.vue';
import StageSelect from './StageSelect.vue';
import { alreadyThereNotice, moveLeadsTitle, moveNotice, plural, queuedNotice } from './notices';
import { useLeadMoves, type LeadBefore } from './useLeadMoves';

export type BuiltInBulkAction = 'move' | 'crawl' | 'enrich';

export interface LeadRef {
  readonly id: string;
  readonly company_id: string | null;
  readonly stage_key: string | null;
  readonly outcome_reason?: string | null;
}

const props = withDefaults(
  defineProps<{
    campaignId: string;
    selection: readonly LeadRef[];
    stages: readonly PipelineStage[];
    actions?: readonly BuiltInBulkAction[];
    stageReasons?: OutcomeReasons | null;
  }>(),
  { actions: () => ['move', 'crawl', 'enrich'], stageReasons: null },
);
const emit = defineEmits<{ clear: []; done: []; narrow: [ids: string[]] }>();

const companyIds = computed(() => [...new Set(props.selection.flatMap((lead) => (lead.company_id ? [lead.company_id] : [])))]);

const targetStage = ref<string | null>(null);
const moves = useLeadMoves(() => props.campaignId, { stages: () => props.stages, reasons: () => props.stageReasons });
const move = moves.move.bulk;
const targetLabel = computed(() => (targetStage.value ? moves.stageLabel(targetStage.value) : ''));
const targetReason = computed<OutcomeReason>(() => (targetStage.value ? (moves.move.reasonFor(targetStage.value) ?? {}) : {}));
const toMove = computed(() => props.selection.filter((lead) => lead.stage_key !== targetStage.value));
const reasonOpen = ref(false);

const before = (lead: LeadRef): LeadBefore => ({ id: lead.id, stageKey: lead.stage_key, reason: lead.outcome_reason ?? null });

function startMove() {
  if (!targetStage.value) return;
  if (toMove.value.length === 0) {
    moves.notices.show({ text: alreadyThereNotice(targetLabel.value), tone: 'info' });
    return;
  }
  reasonOpen.value = true;
}

async function moveSelection(reason: string | null) {
  const stageKey = targetStage.value;
  if (!stageKey) return;
  const leads = toMove.value;
  const skipped = props.selection.length - leads.length;
  const result = await moves.move.moveMany(leads.map((lead) => lead.id), stageKey, reason).catch(() => null);
  reasonOpen.value = false;
  if (!result) return;
  const failed = result.failed.map((failure) => failure.args.p_enrollment_id);
  const tried = leads.slice(0, result.done + result.failed.length);
  const moved = tried.filter((lead) => !failed.includes(lead.id));
  const clean = !result.failed.length && !result.stoppedBy;
  moves.announce(moved.map(before), moveNotice({ ...result, skipped }, moves.stageLabel(stageKey)), clean ? 'success' : 'warning');
  if (clean) {
    emit('done');
    return;
  }
  emit('narrow', [...failed, ...leads.slice(tried.length).map((lead) => lead.id)]);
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
const enricherOptions = computed(() => enrichers.rows.value.map((enricher) => ({ value: enricher.id, label: enricher.name })));

function queued(count: number) {
  moves.notices.show({ text: queuedNotice(count), tone: count === 0 ? 'info' : 'success' });
  emit('done');
}
</script>

<template>
  <div v-if="selection.length > 0" class="flex flex-col gap-2 rounded-md border border-border bg-muted px-3 py-2 text-sm" role="region" aria-label="Bulk actions">
    <div class="flex flex-wrap items-center gap-3">
      <span class="font-medium">{{ plural(selection.length, 'lead', 'leads') }} selected</span>
      <Button size="sm" variant="ghost" @click="emit('clear')">Clear</Button>
      <span v-if="actions.includes('move') && move.allowed.value" class="flex items-center gap-2">
        <StageSelect v-model="targetStage" :stages="stages" label="Target stage" placeholder="Move to…" class="w-40" />
        <Button size="sm" :disabled="!targetStage" :pending="move.pending.value" @click="startMove">
          {{ move.pending.value ? `Moving ${move.processed.value + 1} of ${move.total.value}` : 'Move' }}
        </Button>
      </span>
      <ActionButton
        v-if="actions.includes('crawl')"
        action="queue_crawl"
        :args="() => ({ p_company_ids: companyIds })"
        size="sm"
        :disabled="companyIds.length === 0"
        @done="queued"
      >
        Crawl again
      </ActionButton>
      <span v-if="actions.includes('enrich') && enrichers.rows.value.length" class="flex items-center gap-2">
        <Select v-model="enricherId" :options="enricherOptions" placeholder="Re-run…" size="sm" class="w-44" aria-label="Enricher" />
        <ActionButton
          action="run_enricher"
          :args="() => ({ p_enricher_id: enricherId, p_company_ids: companyIds })"
          size="sm"
          :disabled="!enricherId || companyIds.length === 0"
          @done="queued"
        >
          Run
        </ActionButton>
      </span>
      <slot :selection="selection" :clear="() => emit('clear')" />
    </div>
    <ActionError v-if="move.error.value" :error="move.error.value" variant="block" />
  </div>
  <ReasonDialog
    v-model:open="reasonOpen"
    :title="moveLeadsTitle(toMove.length, targetLabel)"
    :description="targetReason.title"
    :label="targetReason.label"
    :required="targetReason.required"
    :choices="targetReason.choices"
    submit-label="Move"
    :pending="move.pending.value"
    @submit="moveSelection"
  />
</template>
