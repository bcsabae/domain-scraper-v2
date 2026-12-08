<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ArrowDown, ArrowUp } from 'lucide-vue-next';
import {
  DEFAULT_BOARD_SORT,
  parseSort,
  toggleSort,
  useCampaignBoard,
  useFieldDefinitions,
  type BoardColumn,
  type BoardFilter,
  type BoardRow,
  type OutcomeReasons,
  type StageFilter,
} from '@crm/vue';
import Button from '../primitives/Button.vue';
import ActionError from '../parts/ActionError.vue';
import StateView from '../parts/StateView.vue';
import BulkActionBar, { type BuiltInBulkAction, type LeadRef } from './BulkActionBar.vue';
import ColumnChooser from './ColumnChooser.vue';
import LeadCell from './LeadCell.vue';
import PresetPicker from './PresetPicker.vue';
import StageMoveControl from './StageMoveControl.vue';
import StageReasonDialog from './StageReasonDialog.vue';
import { BUILT_IN_LEAD_COLUMNS, customColumns, DEFAULT_LEAD_COLUMNS, fieldColumns, INTERACTIVE_KINDS, pickColumns, type CustomColumn, type LeadColumn } from './leadColumns';
import { useLeadMoves } from './useLeadMoves';
import { useFillHeight } from './useFillHeight';

const columns = defineModel<readonly string[]>('columns', { default: () => DEFAULT_LEAD_COLUMNS });
const sort = defineModel<string>('sort', { default: DEFAULT_BOARD_SORT });

const props = withDefaults(
  defineProps<{
    campaignId: string;
    stageFilter?: StageFilter | null;
    filters?: readonly BoardFilter[];
    anyOf?: readonly BoardFilter[];
    pageSize?: number;
    extraColumns?: readonly CustomColumn[];
    selectable?: boolean;
    bulkActions?: readonly BuiltInBulkAction[];
    stageReasons?: OutcomeReasons | null;
    presets?: boolean;
    tableId?: string | null;
    emptyText?: string;
    fill?: boolean;
    clickable?: boolean;
    fillGap?: number;
  }>(),
  {
    stageFilter: null,
    filters: () => [],
    anyOf: () => [],
    pageSize: 50,
    extraColumns: () => [],
    selectable: true,
    stageReasons: null,
    bulkActions: () => ['move', 'crawl', 'enrich'],
    presets: true,
    tableId: null,
    emptyText: 'No leads here.',
    fill: false,
    clickable: true,
    fillGap: 24,
  },
);
const emit = defineEmits<{ rowClick: [row: BoardRow] }>();

const board = useCampaignBoard({
  campaignId: () => props.campaignId,
  stageFilter: () => props.stageFilter,
  filters: () => props.filters,
  anyOf: () => props.anyOf,
  sort,
  pageSize: () => props.pageSize,
});

const companyFields = useFieldDefinitions('company', () => props.campaignId);
const enrollmentFields = useFieldDefinitions('enrollment', () => props.campaignId);
const available = computed(() => [
  ...BUILT_IN_LEAD_COLUMNS,
  ...fieldColumns(companyFields.definitions.value, 'company'),
  ...fieldColumns(enrollmentFields.definitions.value, 'enrollment'),
  ...customColumns(props.extraColumns),
]);
const shown = computed(() => pickColumns(columns.value, available.value));
const sortedBy = computed(() => parseSort(sort.value)[0] ?? null);

const moves = useLeadMoves(() => props.campaignId, { stages: () => board.stages.stages.value, reasons: () => props.stageReasons });
const rowMove = moves.move;
const movingRow = ref<string | null>(null);

async function moveRow(row: BoardRow, stageKey: string): Promise<boolean> {
  movingRow.value = row.id;
  const moved = await moves.moveLead({ id: row.id, name: leadName(row), stageKey: row.stage_key, reason: row.outcome_reason }, stageKey);
  movingRow.value = null;
  return moved;
}

function leadName(row: BoardRow): string | null {
  return row.company_name ?? row.domain;
}

function leadRef(row: BoardRow): LeadRef {
  return { id: row.id, company_id: row.company_id, stage_key: row.stage_key, outcome_reason: row.outcome_reason };
}

const root = ref<HTMLElement | null>(null);
const scrollBox = ref<HTMLElement | null>(null);
const footer = ref<HTMLElement | null>(null);
const fillHeight = useFillHeight(root, scrollBox, footer, () => props.fill, () => props.fillGap);
const scrollStyle = computed(() => (fillHeight.height.value === null ? undefined : { maxHeight: `${fillHeight.height.value}px` }));

const CHECKBOX_CELL = 'sticky left-0 w-10 min-w-10 bg-inherit px-3 py-2';
const firstColumnLeft = computed(() => (props.selectable ? 'left-10' : 'left-0'));

function cellClass(index: number, part: 'head' | 'body'): string | undefined {
  if (index !== 0) return part === 'head' ? 'z-20' : undefined;
  return `sticky ${firstColumnLeft.value} bg-inherit shadow-[inset_-1px_0_0_var(--color-border)] ${part === 'head' ? 'z-30' : 'z-10'}`;
}

const isInteractive = (column: LeadColumn) => INTERACTIVE_KINDS.has(column.kind);

const selected = ref(new Map<string, LeadRef>());
const selection = computed(() => [...selected.value.values()]);
const rows = computed(() => board.rows.value);
const pageSelected = computed(() => rows.value.length > 0 && rows.value.every((row) => selected.value.has(row.id)));

watch(
  () => JSON.stringify([props.campaignId, board.selectedKeys.value, props.filters, props.anyOf]),
  () => clearSelection(),
);

watch(rows, (current) => {
  const fresh = current.filter((row) => selected.value.get(row.id)?.stage_key !== undefined && selected.value.get(row.id)?.stage_key !== row.stage_key);
  if (fresh.length === 0) return;
  const next = new Map(selected.value);
  for (const row of fresh) next.set(row.id, leadRef(row));
  selected.value = next;
});

function clearSelection() {
  selected.value = new Map();
}

function setSelected(changed: readonly BoardRow[], on: boolean) {
  const next = new Map(selected.value);
  for (const row of changed) {
    if (on) next.set(row.id, leadRef(row));
    else next.delete(row.id);
  }
  selected.value = next;
}

function narrowSelection(ids: readonly string[]) {
  selected.value = new Map([...selected.value].filter(([id]) => ids.includes(id)));
}

function sortBy(column: BoardColumn) {
  sort.value = toggleSort(sort.value, column);
}
</script>

<template>
  <div ref="root" class="flex flex-col gap-3">
    <div v-if="presets || $slots.toolbar" class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2"><slot name="toolbar" /></div>
      <div v-if="presets" class="flex items-center gap-2">
        <PresetPicker v-model:columns="columns" v-model:sort="sort" :campaign-id="campaignId" :table-id="tableId" />
        <ColumnChooser v-model="columns" :available="available" />
      </div>
    </div>
    <BulkActionBar
      v-if="selectable"
      :campaign-id="campaignId"
      :selection="selection"
      :stages="board.stages.stages.value"
      :actions="bulkActions"
      :stage-reasons="stageReasons"
      @clear="clearSelection"
      @done="clearSelection"
      @narrow="narrowSelection"
    >
      <template #default="scope"><slot name="bulk-actions" v-bind="scope" /></template>
    </BulkActionBar>
    <ActionError v-if="!rowMove.asking.value" :error="rowMove.error.value" variant="block" />
    <div class="rounded-md border border-border bg-surface">
      <div ref="scrollBox" class="overflow-auto rounded-t-md" :style="scrollStyle" data-testid="lead-table-scroll">
        <StateView
          :loading="board.isLoading.value"
          :error="board.error.value"
          :empty="rows.length === 0"
          :empty-text="emptyText"
          @retry="board.refetch()"
        >
          <table class="w-full border-separate border-spacing-0 text-sm">
            <thead class="text-left text-muted-foreground">
              <tr class="bg-surface">
                <th v-if="selectable" :class="[CHECKBOX_CELL, 'top-0 z-30 border-b border-border']">
                  <input type="checkbox" aria-label="Select all on this page" :checked="pageSelected" @change="setSelected(rows, ($event.target as HTMLInputElement).checked)" />
                </th>
                <th
                  v-for="(column, index) in shown"
                  :key="column.id"
                  class="sticky top-0 border-b border-border bg-surface px-3 py-2 font-medium whitespace-nowrap"
                  :class="cellClass(index, 'head')"
                  :aria-sort="sortedBy && column.sort === sortedBy.column ? (sortedBy.ascending === false ? 'descending' : 'ascending') : undefined"
                >
                  <button v-if="column.sort" type="button" class="inline-flex items-center gap-1 hover:text-foreground" @click="sortBy(column.sort)">
                    {{ column.label }}
                    <template v-if="sortedBy && column.sort === sortedBy.column">
                      <ArrowDown v-if="sortedBy.ascending === false" class="size-3" aria-hidden="true" />
                      <ArrowUp v-else class="size-3" aria-hidden="true" />
                    </template>
                  </button>
                  <template v-else>{{ column.label }}</template>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in rows"
                :key="row.id"
                :tabindex="clickable ? 0 : undefined"
                class="align-top [&:last-child>td]:border-b-0 [&>td]:border-b [&>td]:border-border"
                :class="[selected.has(row.id) ? 'bg-selected' : 'bg-surface', clickable ? 'cursor-pointer hover:bg-muted focus-visible:bg-muted focus-visible:outline-none' : '']"
                @click="clickable && emit('rowClick', row)"
                @keydown.enter.self="clickable && emit('rowClick', row)"
              >
                <td v-if="selectable" :class="[CHECKBOX_CELL, 'z-10']" @click.stop>
                  <input
                    type="checkbox"
                    :aria-label="`Select ${leadName(row) ?? 'lead'}`"
                    :checked="selected.has(row.id)"
                    @change="setSelected([row], ($event.target as HTMLInputElement).checked)"
                  />
                </td>
                <td v-for="(column, index) in shown" :key="column.id" class="px-3 py-2" :class="cellClass(index, 'body')">
                  <slot :name="`cell-${column.id}`" :row="row" :column="column">
                    <span v-if="column.kind === 'move'" @click.stop>
                      <StageMoveControl
                        :stages="board.stages.stages.value"
                        :current-key="row.stage_key"
                        :apply="(stageKey) => moveRow(row, stageKey)"
                        :label="`Move ${leadName(row) ?? 'lead'} to stage`"
                        :pending="movingRow === row.id && rowMove.pending.value"
                        :disabled="!rowMove.allowed.value"
                      />
                    </span>
                    <span v-else-if="isInteractive(column)" @click.stop><LeadCell :row="row" :column="column" /></span>
                    <LeadCell v-else :row="row" :column="column" />
                  </slot>
                </td>
              </tr>
            </tbody>
          </table>
        </StateView>
      </div>
      <div v-if="(board.total.value ?? 0) > 0" ref="footer" class="flex items-center justify-between border-t border-border px-3 py-2 text-sm text-muted-foreground">
        <span>{{ board.total.value }} {{ board.total.value === 1 ? 'lead' : 'leads' }} · page {{ board.pageIndex.value + 1 }} of {{ board.pageCount.value }}</span>
        <span class="flex gap-2">
          <Button size="sm" :disabled="!board.hasPrevious.value" @click="board.previous()">Previous</Button>
          <Button size="sm" :disabled="!board.hasNext.value" @click="board.next()">Next</Button>
        </span>
      </div>
    </div>
    <StageReasonDialog :move="rowMove" :stages="board.stages.stages.value" />
  </div>
</template>
