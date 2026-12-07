<script setup lang="ts">
import { computed } from 'vue';
import { isWebUrl } from '@crm/core';
import { fieldType, type FactRow, type FieldDefinition } from '@crm/vue';
import Badge from '../primitives/Badge.vue';
import { formatFieldValue, sourceLabel } from '../parts/fieldFormat';
import { formatDateTime } from '../parts/format';

const props = defineProps<{ definition: Pick<FieldDefinition, 'type'>; fact: Pick<FactRow, 'value' | 'source' | 'source_url' | 'observed_at'> }>();

const href = computed(() => (isWebUrl(props.fact.source_url) ? props.fact.source_url : null));
const tooltip = computed(() =>
  [formatFieldValue(fieldType(props.definition), props.fact.value), formatDateTime(props.fact.observed_at)].filter(Boolean).join(' · '),
);
</script>

<template>
  <Badge class="shrink-0" :title="tooltip" data-source-chip>
    <a v-if="href" :href="href" target="_blank" rel="noopener noreferrer" class="hover:underline">{{ sourceLabel(fact.source) }}</a>
    <template v-else>{{ sourceLabel(fact.source) }}</template>
  </Badge>
</template>
