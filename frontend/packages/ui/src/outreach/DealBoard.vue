<script setup lang="ts">
import { computed, ref } from 'vue';
import { useAction, useDealBoard, useNotices, type DealCard, type DealTotal } from '@crm/vue';
import Button from '../primitives/Button.vue';
import Select from '../primitives/Select.vue';
import ActionError from '../parts/ActionError.vue';
import StateView from '../parts/StateView.vue';
import TruncatedNotice from '../parts/TruncatedNotice.vue';
import { formatNumber } from '../parts/format';
import CloseDealDialog from './CloseDealDialog.vue';
import { reversal } from './reversal';

const props = withDefaults(defineProps<{ pipelineId: string | null | undefined; lostReasons?: readonly string[]; locale?: string }>(), { lostReasons: () => [] });

const board = useDealBoard(() => props.pipelineId);
const move = useAction('move_deal');
const moveBack = useAction('move_deal');
const notices = useNotices();
const movingId = ref<string | null>(null);
const resets = ref(0);
const stageOptions = computed(() => board.openStages.value.map((stage) => ({ value: stage.key ?? '', label: stage.label })));
const closing = ref<DealCard | null>(null);
const closeOpen = computed({
  get: () => closing.value !== null,
  set: (open) => {
    if (!open) closing.value = null;
  },
});

const money = (value: number | null, currency: string | null) => formatNumber(value, { currency, ...(props.locale ? { locale: props.locale } : {}) });
const totalText = (totals: readonly DealTotal[]) => totals.map((t) => money(t.value, t.currency)).join(' + ');
const stageLabel = (key: string | null) => board.openStages.value.find((stage) => stage.key === key)?.label ?? key ?? '';

async function moveTo(deal: DealCard, stageKey: string) {
  if (!stageKey || stageKey === deal.stage_key) return;
  const from = deal.stage_key;
  move.reset();
  movingId.value = deal.id;
  try {
    await move.run({ p_deal_id: deal.id, p_stage_key: stageKey });
    notices.show({
      text: `${deal.name} moved to ${stageLabel(stageKey)}.`,
      ...(from ? { action: reversal(notices, 'Undo', () => moveBack.run({ p_deal_id: deal.id, p_stage_key: from }), `${deal.name} moved back to ${stageLabel(from)}.`) } : {}),
    });
  } catch {
    resets.value += 1;
  } finally {
    movingId.value = null;
  }
}
</script>

<template>
  <section class="flex flex-col gap-3" aria-label="Deal board">
    <ActionError :error="move.error.value" variant="block" />
    <TruncatedNotice v-if="board.truncated.value" :shown="board.shown.value" :total="board.total.value" noun="open deals" />
    <StateView :loading="board.isLoading.value" :error="board.error.value" :empty="board.columns.value.length === 0" empty-text="This pipeline has no open stages." @retry="board.refetch()">
      <p v-if="board.isEmpty.value" class="text-sm text-muted-foreground">No open deals.</p>
      <div class="flex gap-3 overflow-x-auto pb-2">
        <div v-for="column in board.columns.value" :key="column.stage.id" class="flex w-64 shrink-0 flex-col gap-2 rounded-md bg-muted p-2" :aria-label="column.stage.label" role="region">
          <header class="flex items-baseline justify-between gap-2 px-1">
            <h3 class="text-sm font-semibold">{{ column.stage.label }}</h3>
            <span class="text-xs text-muted-foreground tabular-nums">{{ [String(column.deals.length), totalText(column.totals)].filter(Boolean).join(' · ') }}</span>
          </header>
          <article v-for="deal in column.deals" :key="deal.id" class="flex flex-col gap-2 rounded-md border border-border bg-surface p-2 text-sm" :aria-label="deal.name">
            <div class="flex flex-col">
              <span class="font-medium">{{ deal.name }}</span>
              <span class="text-xs text-muted-foreground">{{ [deal.company_name, money(deal.value, deal.currency)].filter(Boolean).join(' · ') }}</span>
            </div>
            <div v-if="move.allowed.value" class="flex items-center gap-1">
              <Select
                :key="`${deal.id}-${resets}`"
                :model-value="deal.stage_key ?? ''"
                :options="stageOptions"
                :disabled="movingId === deal.id"
                size="sm"
                class="min-w-0 flex-1 px-1 text-xs"
                :aria-label="`Move ${deal.name}`"
                @update:model-value="moveTo(deal, $event)"
              />
              <Button size="sm" @click="closing = deal">Close…</Button>
            </div>
          </article>
        </div>
      </div>
    </StateView>
    <CloseDealDialog v-if="closing" v-model:open="closeOpen" :deal-id="closing.id" :deal-name="closing.name" :lost-reasons="lostReasons" />
  </section>
</template>
