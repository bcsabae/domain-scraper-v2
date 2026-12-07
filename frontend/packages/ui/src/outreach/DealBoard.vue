<script setup lang="ts">
import { computed, ref } from 'vue';
import { useAction, useDealBoard, type DealCard } from '@crm/vue';
import Button from '../primitives/Button.vue';
import StateView from '../parts/StateView.vue';
import CloseDealDialog from './CloseDealDialog.vue';

const props = withDefaults(defineProps<{ pipelineId: string | null | undefined; lostReasons?: readonly string[]; locale?: string }>(), { lostReasons: () => [] });

const board = useDealBoard(() => props.pipelineId);
const move = useAction('move_deal');
const movingId = ref<string | null>(null);
const closing = ref<DealCard | null>(null);
const closeOpen = computed({
  get: () => closing.value !== null,
  set: (open) => {
    if (!open) closing.value = null;
  },
});

function money(value: number | null, currency: string | null): string | null {
  if (value === null) return null;
  return currency
    ? new Intl.NumberFormat(props.locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format(value)
    : new Intl.NumberFormat(props.locale).format(value);
}

async function moveTo(deal: DealCard, select: HTMLSelectElement) {
  const stageKey = select.value;
  if (!stageKey || stageKey === deal.stage_key) return;
  move.reset();
  movingId.value = deal.id;
  try {
    await move.run({ p_deal_id: deal.id, p_stage_key: stageKey });
  } catch {
    select.value = deal.stage_key ?? '';
  } finally {
    movingId.value = null;
  }
}
</script>

<template>
  <section class="flex flex-col gap-3" aria-label="Deal board">
    <p v-if="move.error.value" class="text-sm text-danger" role="alert">{{ move.error.value.userMessage }}</p>
    <StateView :loading="board.isLoading.value" :error="board.error.value" :empty="board.columns.value.length === 0" empty-text="This pipeline has no open stages." @retry="board.refetch()">
      <p v-if="board.isEmpty.value" class="text-sm text-muted-foreground">No open deals.</p>
      <div class="flex gap-3 overflow-x-auto pb-2">
        <div v-for="column in board.columns.value" :key="column.stage.id" class="flex w-64 shrink-0 flex-col gap-2 rounded-md bg-muted p-2" :aria-label="column.stage.label" role="region">
          <header class="flex items-baseline justify-between px-1">
            <h3 class="text-sm font-semibold">{{ column.stage.label }}</h3>
            <span class="text-xs text-muted-foreground">{{ column.deals.length }}</span>
          </header>
          <article v-for="deal in column.deals" :key="deal.id" class="flex flex-col gap-2 rounded-md border border-border bg-surface p-2 text-sm" :aria-label="deal.name">
            <div class="flex flex-col">
              <span class="font-medium">{{ deal.name }}</span>
              <span class="text-xs text-muted-foreground">{{ [deal.company_name, money(deal.value, deal.currency)].filter(Boolean).join(' · ') }}</span>
            </div>
            <div v-if="move.allowed.value" class="flex items-center gap-1">
              <select
                :aria-label="`Move ${deal.name}`"
                :value="deal.stage_key ?? ''"
                :disabled="movingId === deal.id"
                class="h-8 min-w-0 flex-1 rounded-md border border-border bg-surface px-1 text-xs"
                @change="moveTo(deal, $event.target as HTMLSelectElement)"
              >
                <option v-for="stage in board.openStages.value" :key="stage.id" :value="stage.key ?? ''">{{ stage.label }}</option>
              </select>
              <Button size="sm" variant="ghost" @click="closing = deal">Close…</Button>
            </div>
          </article>
        </div>
      </div>
    </StateView>
    <CloseDealDialog v-if="closing" v-model:open="closeOpen" :deal-id="closing.id" :deal-name="closing.name" :lost-reasons="lostReasons" />
  </section>
</template>
