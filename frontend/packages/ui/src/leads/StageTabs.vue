<script setup lang="ts">
import { computed } from 'vue';
import { stageKeys, sumCounts, type PipelineStage } from '@crm/vue';
import { cn } from '../cn';

const model = defineModel<string | null>({ default: null });
const props = defineProps<{ stages: readonly PipelineStage[]; counts: Readonly<Record<string, number>>; allLabel?: string }>();

const tabs = computed(() => [
  { key: null, label: props.allLabel ?? 'All', count: sumCounts(props.counts, stageKeys(props.stages)) },
  ...props.stages.flatMap((stage) => (stage.key ? [{ key: stage.key, label: stage.label, count: props.counts[stage.key] ?? 0 }] : [])),
]);
</script>

<template>
  <div role="tablist" class="flex flex-wrap gap-1 border-b border-border">
    <button
      v-for="tab in tabs"
      :key="tab.key ?? ''"
      type="button"
      role="tab"
      :aria-selected="model === tab.key"
      :class="cn('-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2 text-sm', model === tab.key ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')"
      @click="model = tab.key"
    >
      {{ tab.label }}
      <span class="rounded-full bg-muted px-2 text-xs tabular-nums">{{ tab.count }}</span>
    </button>
  </div>
</template>
