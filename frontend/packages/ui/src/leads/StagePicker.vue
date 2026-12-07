<script setup lang="ts">
import type { OutcomeReasons, PipelineStage } from '@crm/vue';
import ActionError from '../parts/ActionError.vue';
import StageMoveControl from './StageMoveControl.vue';
import StageReasonDialog from './StageReasonDialog.vue';
import { useLeadMoves } from './useLeadMoves';

const props = defineProps<{
  campaignId: string;
  enrollmentId: string;
  stages: readonly PipelineStage[];
  currentKey: string | null;
  currentReason?: string | null;
  leadName?: string | null;
  stageReasons?: OutcomeReasons | null;
}>();
const emit = defineEmits<{ moved: [stageKey: string] }>();

const moves = useLeadMoves(() => props.campaignId, { stages: () => props.stages, reasons: () => props.stageReasons });
const move = moves.move;

async function apply(stageKey: string): Promise<boolean> {
  const lead = { id: props.enrollmentId, name: props.leadName ?? null, stageKey: props.currentKey, reason: props.currentReason ?? null };
  const moved = await moves.moveLead(lead, stageKey);
  if (moved) emit('moved', stageKey);
  return moved;
}
</script>

<template>
  <span v-if="move.allowed.value" class="inline-flex flex-col gap-1">
    <StageMoveControl :stages="stages" :current-key="currentKey" :apply="apply" :pending="move.pending.value" />
    <ActionError v-if="!move.asking.value" :error="move.error.value" />
    <StageReasonDialog :move="move" :stages="stages" />
  </span>
</template>
