<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ArrowDown, ArrowUp } from 'lucide-vue-next';
import type { Filter } from '@crm/core';
import { DEFAULT_BOARD_SORT, parseSort, toggleSort, useCampaignBoard, useFieldDefinitions, type BoardColumn, type BoardRow, type StageFilter } from '@crm/vue';
import Button from '../primitives/Button.vue';
import StateView from '../parts/StateView.vue';
import BulkActionBar, { type BuiltInBulkAction, type LeadRef } from './BulkActionBar.vue';
import { outcomeReasonsOf, type OutcomeReason } from '@crm/vue';
import ColumnChooser from './ColumnChooser.vue';
import LeadCell from './LeadCell.vue';
import PresetPicker from './PresetPicker.vue';
import { BUILT_IN_LEAD_COLUMNS, customColumns, DEFAULT_LEAD_COLUMNS, fieldColumns, pickColumns, type CustomColumn } from './leadColumns';

const columns = defineModel<readonly string[]>('columns', { default: () => DEFAULT_LEAD_COLUMNS });
const sort = defineModel<string>('sort', { default: DEFAULT_BOARD_SORT });

const props = withDefaults(
  defineProps<{
    campaignId: string;
    stageFilter?: StageFilter | null;
    filters?: readonly Filter[];
    pageSize?: number;
    extraColumns?: readonly CustomColumn[];
    selectable?: boolean;
    bulkActions?: readonly BuiltInBulkAction[];
    stageReasons?: Readonly<Record<string, OutcomeReason>>;
    presets?: boolean;
    emptyText?: string;
  }>(),
  {
    stageFilter: null,
    filters: () => [],
    pageSize: 50,
    extraColumns: () => [],
    selectable: true,
    bulkActions: () => ['move', 'crawl', 'enrich'],
    presets: true,
    emptyText: 'No leads here.',
  },
);
const emit = defineEmits<{ rowClick: [row: BoardRow] }>();

const board = useCampaignBoard({
  campaignId: () => props.campaignId,
  stageFilter: () => props.stageFilter,
  filters: () => props.filters,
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

const selected = ref(new Map<string, LeadRef>());
const selection = computed(() => [...selected.value.values()]);
const rows = computed(() => board.rows.value);
const reasons = computed(() => props.stageReasons ?? outcomeReasonsOf(board.stages.campaign.value?.view));
const pageSelected = computed(() => rows.value.length > 0 && rows.value.every((row) => selected.value.has(row.id)));

watch(
  () => JSON.stringify([props.campaignId, board.selectedKeys.value, props.filters]),
  () => clearSelection(),
);

watch(rows, (current) => {
  const fresh = current.filter((row) => selected.value.get(row.id)?.stage_key !== undefined && selected.value.get(row.id)?.stage_key !== row.stage_key);
  if (fresh.length === 0) return;
  const next = new Map(selected.value);
  for (const row of fresh) next.set(row.id, { id: row.id, company_id: row.company_id, stage_key: row.stage_key });
  selected.value = next;
});

function clearSelection() {
  selected.value = new Map();
}

function setSelected(changed: readonly BoardRow[], on: boolean) {
  const next = new Map(selected.value);
  for (const row of changed) {
    if (on) next.set(row.id, { id: row.id, company_id: row.company_id, stage_key: row.stage_key });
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
  <div class="flex flex-col gap-3">
    <div v-if="presets || $slots.toolbar" class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2"><slot name="toolbar" /></div>
      <div v-if="presets" class="flex items-center gap-2">
        <PresetPicker v-model:columns="columns" v-model:sort="sort" :campaign-id="campaignId" />
        <ColumnChooser v-model="columns" :available="available" />
      </div>
    </div>
    <BulkActionBar v-if="selectable" :selection="selection" :stages="board.stages.stages.value" :actions="bulkActions" :stage-reasons="reasons" @clear="clearSelection" @done="clearSelection" @narrow="narrowSelection">
      <template #default="scope"><slot name="bulk-actions" v-bind="scope" /></template>
    </BulkActionBar>
    <div class="overflow-x-auto rounded-md border border-border bg-surface">
      <StateView
        :loading="board.isLoading.value"
        :error="board.error.value"
        :empty="rows.length === 0"
        :empty-text="emptyText"
        @retry="board.refetch()"
      >
        <table class="w-full text-sm">
          <thead class="text-left text-muted-foreground">
            <tr class="border-b border-border">
              <th v-if="selectable" class="w-8 px-3 py-2">
                <input type="checkbox" aria-label="Select all on this page" :checked="pageSelected" @change="setSelected(rows, ($event.target as HTMLInputElement).checked)" />
              </th>
              <th v-for="column in shown" :key="column.id" class="px-3 py-2 font-medium whitespace-nowrap" :aria-sort="sortedBy && column.sort === sortedBy.column ? (sortedBy.ascending === false ? 'descending' : 'ascending') : undefined">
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
              tabindex="0"
              class="cursor-pointer border-b border-border align-top last:border-0 hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
              @click="emit('rowClick', row)"
              @keydown.enter.self="emit('rowClick', row)"
            >
              <td v-if="selectable" class="px-3 py-2" @click.stop>
                <input
                  type="checkbox"
                  :aria-label="`Select ${row.company_name ?? row.domain ?? 'lead'}`"
                  :checked="selected.has(row.id)"
                  @change="setSelected([row], ($event.target as HTMLInputElement).checked)"
                />
              </td>
              <td v-for="column in shown" :key="column.id" class="px-3 py-2" :class="column.kind === 'crawl' || column.kind === 'enrichments' ? undefined : 'max-w-64 truncate'">
                <slot :name="`cell-${column.id}`" :row="row" :column="column">
                  <span v-if="column.kind === 'crawl' || column.kind === 'enrichments'" @click.stop><LeadCell :row="row" :column="column" /></span>
                  <LeadCell v-else :row="row" :column="column" />
                </slot>
              </td>
            </tr>
          </tbody>
        </table>
      </StateView>
      <div v-if="(board.total.value ?? 0) > 0" class="flex items-center justify-between border-t border-border px-3 py-2 text-sm text-muted-foreground">
        <span>{{ board.total.value }} leads · page {{ board.pageIndex.value + 1 }} of {{ board.pageCount.value }}</span>
        <span class="flex gap-2">
          <Button size="sm" :disabled="!board.hasPrevious.value" @click="board.previous()">Previous</Button>
          <Button size="sm" :disabled="!board.hasNext.value" @click="board.next()">Next</Button>
        </span>
      </div>
    </div>
  </div>
</template>
