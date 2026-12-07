<script setup lang="ts">
import { ref } from 'vue';
import { useAction, type PipelineStage } from '@crm/vue';
import StageSelect from './StageSelect.vue';

const props = defineProps<{ enrollmentId: string; stages: readonly PipelineStage[]; currentKey: string | null }>();
const emit = defineEmits<{ moved: [stageKey: string] }>();

const move = useAction('move_stage');
const resets = ref(0);

function choose(stageKey: string | null) {
  if (!stageKey || stageKey === props.currentKey) return;
  move
    .run({ p_enrollment_id: props.enrollmentId, p_stage_key: stageKey })
    .then(() => emit('moved', stageKey))
    .catch(() => {
      resets.value += 1;
    });
}
</script>

<template>
  <span v-if="move.allowed.value" class="inline-flex flex-col gap-1">
    <StageSelect :key="resets" :model-value="currentKey" :stages="stages" label="Move to stage" :disabled="move.pending.value" @update:model-value="choose" />
    <span v-if="move.error.value" class="text-xs text-danger" role="alert">{{ move.error.value.userMessage }}</span>
  </span>
</template>
