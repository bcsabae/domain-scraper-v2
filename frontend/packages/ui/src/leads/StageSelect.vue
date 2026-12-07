<script setup lang="ts">
import type { PipelineStage } from '@crm/vue';

const model = defineModel<string | null>({ default: null });
defineProps<{ stages: readonly PipelineStage[]; label?: string; placeholder?: string; disabled?: boolean }>();
</script>

<template>
  <select
    :aria-label="label ?? 'Stage'"
    :value="model ?? ''"
    :disabled="disabled"
    class="h-8 rounded-md border border-border bg-surface px-2 text-sm disabled:opacity-50"
    @change="model = ($event.target as HTMLSelectElement).value || null"
  >
    <option v-if="placeholder" value="">{{ placeholder }}</option>
    <template v-for="stage in stages" :key="stage.id">
      <option v-if="stage.key" :value="stage.key">{{ stage.label }}</option>
    </template>
  </select>
</template>
