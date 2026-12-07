<script setup lang="ts">
import { computed } from 'vue';
import type { PipelineStage } from '@crm/vue';
import Select from '../primitives/Select.vue';

const model = defineModel<string | null>({ default: null });
const props = defineProps<{ stages: readonly PipelineStage[]; label?: string; placeholder?: string; disabled?: boolean; class?: string }>();

const options = computed(() => props.stages.flatMap((stage) => (stage.key ? [{ value: stage.key, label: stage.label }] : [])));
const value = computed({ get: () => model.value ?? '', set: (next: string) => (model.value = next || null) });
</script>

<template>
  <Select v-model="value" :options="options" :placeholder="placeholder" :disabled="disabled" size="sm" :class="props.class ?? 'w-auto'" :aria-label="label ?? 'Stage'" />
</template>
