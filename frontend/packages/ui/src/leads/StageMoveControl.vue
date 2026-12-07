<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { PipelineStage } from '@crm/vue';
import Button from '../primitives/Button.vue';
import StageSelect from './StageSelect.vue';

const props = defineProps<{
  stages: readonly PipelineStage[];
  currentKey: string | null;
  apply: (stageKey: string) => Promise<boolean>;
  label?: string;
  pending?: boolean;
  disabled?: boolean;
}>();

const chosen = ref<string | null>(props.currentKey);
watch(
  () => props.currentKey,
  (current) => {
    chosen.value = current;
  },
);

const changed = computed(() => chosen.value !== null && chosen.value !== props.currentKey);

async function submit() {
  if (!chosen.value || !changed.value) return;
  if (!(await props.apply(chosen.value))) chosen.value = props.currentKey;
}
</script>

<template>
  <span class="inline-flex items-center gap-2">
    <StageSelect v-model="chosen" :stages="stages" :label="label ?? 'Move to stage'" :disabled="disabled || pending" class="w-40" />
    <Button size="sm" :disabled="disabled || !changed" :pending="pending" @click="submit">Move</Button>
  </span>
</template>
