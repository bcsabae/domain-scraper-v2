<script setup lang="ts">
import type { BoardRow } from '@crm/vue';
import FieldValue from '../parts/FieldValue.vue';
import { EMPTY_TEXT } from '../parts/fieldFormat';
import { formatDateTime } from '../parts/format';
import CrawlStatusCell from './CrawlStatusCell.vue';
import EnrichmentStatusCell from './EnrichmentStatusCell.vue';
import StageBadge from './StageBadge.vue';
import { fieldValue, type LeadColumn } from './leadColumns';

defineProps<{ row: BoardRow; column: LeadColumn }>();
</script>

<template>
  <span v-if="column.kind === 'text'" :class="row[column.source] ? undefined : 'text-muted-foreground'">{{ row[column.source] || EMPTY_TEXT }}</span>
  <span v-else-if="column.kind === 'datetime'" :class="row[column.source] ? 'whitespace-nowrap' : 'text-muted-foreground'">{{ formatDateTime(row[column.source]) ?? EMPTY_TEXT }}</span>
  <span v-else-if="column.kind === 'contact'" class="flex flex-col">
    <span v-if="row.contact_name || row.contact_email">{{ row.contact_name ?? row.contact_email }}</span>
    <span v-if="row.contact_name && row.contact_email" class="text-xs text-muted-foreground">{{ row.contact_email }}</span>
    <span v-if="!row.contact_name && !row.contact_email" class="text-muted-foreground">{{ EMPTY_TEXT }}</span>
  </span>
  <StageBadge v-else-if="column.kind === 'stage'" :label="row.stage_label" :kind="row.stage_kind" :automatic="row.stage_is_automatic" />
  <CrawlStatusCell v-else-if="column.kind === 'crawl'" :row="row" />
  <EnrichmentStatusCell v-else-if="column.kind === 'enrichments'" :row="row" />
  <FieldValue v-else-if="column.kind === 'field'" :definition="column.definition" :value="fieldValue(row, column)" />
  <span v-else class="text-muted-foreground">{{ EMPTY_TEXT }}</span>
</template>
