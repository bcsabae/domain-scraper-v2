<script setup lang="ts">
import type { BoardRow } from '@crm/vue';
import CellText from '../parts/CellText.vue';
import FieldValue from '../parts/FieldValue.vue';
import { EMPTY_TEXT } from '../parts/fieldFormat';
import { formatDateTime, formatShortDateTime } from '../parts/format';
import CrawlStatusCell from './CrawlStatusCell.vue';
import EnrichmentStatusCell from './EnrichmentStatusCell.vue';
import StageBadge from './StageBadge.vue';
import { fieldValue, type LeadColumn } from './leadColumns';

defineProps<{ row: BoardRow; column: LeadColumn }>();
</script>

<template>
  <CellText v-if="column.kind === 'text'" :text="row[column.source]" />
  <span v-else-if="column.kind === 'datetime'" :class="row[column.source] ? 'whitespace-nowrap' : 'text-muted-foreground'" :title="formatDateTime(row[column.source]) ?? undefined">{{ formatShortDateTime(row[column.source]) ?? EMPTY_TEXT }}</span>
  <span v-else-if="column.kind === 'contact'" class="flex flex-col">
    <CellText :text="row.contact_name ?? row.contact_email" />
    <CellText v-if="row.contact_name && row.contact_email" :text="row.contact_email" class="text-xs text-muted-foreground" />
  </span>
  <StageBadge v-else-if="column.kind === 'stage'" :label="row.stage_label" :kind="row.stage_kind" :automatic="row.stage_is_automatic" />
  <CrawlStatusCell v-else-if="column.kind === 'crawl'" :row="row" />
  <EnrichmentStatusCell v-else-if="column.kind === 'enrichments'" :row="row" />
  <FieldValue v-else-if="column.kind === 'field'" :definition="column.definition" :value="fieldValue(row, column)" truncate />
  <span v-else class="text-muted-foreground">{{ EMPTY_TEXT }}</span>
</template>
