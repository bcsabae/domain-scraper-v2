<script setup lang="ts">
import { computed } from 'vue';
import type { Json } from '@crm/core';
import type { FieldDefinition } from '@crm/vue';
import Badge from '../primitives/Badge.vue';
import FieldValue from './FieldValue.vue';
import { sourceLabel } from './fieldFormat';

const props = defineProps<{
  definition: Pick<FieldDefinition, 'type'>;
  fact: { readonly value: Json; readonly source: string; readonly source_url?: string | null; readonly observed_at?: string | null };
}>();

const sourceHref = computed(() => (props.fact.source_url && /^https?:\/\//i.test(props.fact.source_url) ? props.fact.source_url : null));
const observed = computed(() => (props.fact.observed_at ? new Date(props.fact.observed_at).toLocaleString() : null));
</script>

<template>
  <span class="inline-flex flex-wrap items-center gap-2">
    <FieldValue :definition="definition" :value="fact.value" />
    <Badge :title="observed ?? undefined">
      <a v-if="sourceHref" :href="sourceHref" target="_blank" rel="noopener noreferrer" class="hover:underline">{{ sourceLabel(fact.source) }}</a>
      <template v-else>{{ sourceLabel(fact.source) }}</template>
    </Badge>
  </span>
</template>
