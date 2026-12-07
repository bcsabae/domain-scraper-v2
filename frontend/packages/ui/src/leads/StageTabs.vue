<script setup lang="ts">
import { computed } from 'vue';
import { stageKeys, sumCounts, type PipelineStage } from '@crm/vue';
import Tabs from '../primitives/Tabs.vue';

const model = defineModel<string | null>({ default: null });
const props = defineProps<{ stages: readonly PipelineStage[]; counts: Readonly<Record<string, number>>; allLabel?: string }>();

const tabs = computed(() => [
  { key: null, label: props.allLabel ?? 'All', count: sumCounts(props.counts, stageKeys(props.stages)) },
  ...props.stages.flatMap((stage) => (stage.key ? [{ key: stage.key, label: stage.label, count: props.counts[stage.key] ?? 0 }] : [])),
]);
</script>

<template>
  <Tabs v-model="model" :tabs="tabs" label="Stages" />
</template>
