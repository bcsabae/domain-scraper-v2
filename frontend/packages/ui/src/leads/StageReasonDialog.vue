<script setup lang="ts">
import { computed } from 'vue';
import type { PipelineStage, StageMove } from '@crm/vue';
import ActionError from '../parts/ActionError.vue';
import ReasonDialog from '../parts/ReasonDialog.vue';

const props = withDefaults(defineProps<{ move: StageMove; stages?: readonly Pick<PipelineStage, 'key' | 'label'>[]; submitLabel?: string }>(), {
  stages: () => [],
  submitLabel: undefined,
});

const asking = computed(() => props.move.asking.value);
const stageLabel = computed(() => props.stages.find((stage) => stage.key === asking.value?.stageKey)?.label ?? asking.value?.stageKey ?? '');
const open = computed({
  get: () => asking.value !== null,
  set: (isOpen: boolean) => {
    if (!isOpen) props.move.cancel();
  },
});
</script>

<template>
  <ReasonDialog
    v-model:open="open"
    :title="asking?.reason.title ?? `Move to ${stageLabel}`"
    :label="asking?.reason.label"
    :required="asking?.reason.required"
    :choices="asking?.reason.choices"
    :submit-label="submitLabel ?? stageLabel"
    :pending="move.pending.value"
    @submit="move.answer"
  >
    <ActionError :error="move.error.value" />
  </ReasonDialog>
</template>
