<script setup lang="ts">
import { ref } from 'vue';
import { useStageMove, type OutcomeReasons, type PipelineStage } from '@crm/vue';
import ActionError from '../parts/ActionError.vue';
import StageReasonDialog from './StageReasonDialog.vue';
import StageSelect from './StageSelect.vue';

const props = defineProps<{
  campaignId: string;
  enrollmentId: string;
  stages: readonly PipelineStage[];
  currentKey: string | null;
  stageReasons?: OutcomeReasons | null;
}>();
const emit = defineEmits<{ moved: [stageKey: string] }>();

const move = useStageMove(() => props.campaignId, { reasons: () => props.stageReasons });
const resets = ref(0);

async function choose(stageKey: string | null) {
  if (!stageKey || stageKey === props.currentKey) return;
  if (await move.request(props.enrollmentId, stageKey)) emit('moved', stageKey);
  else resets.value += 1;
}
</script>

<template>
  <span v-if="move.allowed.value" class="inline-flex flex-col gap-1">
    <StageSelect :key="resets" :model-value="currentKey" :stages="stages" label="Move to stage" :disabled="move.pending.value" @update:model-value="choose" />
    <ActionError v-if="!move.asking.value" :error="move.error.value" />
    <StageReasonDialog :move="move" :stages="stages" />
  </span>
</template>
