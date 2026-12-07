<script setup lang="ts">
import { computed } from 'vue';
import { useStageMove, type OutcomeReason, type PipelineStage } from '@crm/vue';
import Button from '../primitives/Button.vue';
import ActionError from '../parts/ActionError.vue';
import StageReasonDialog from './StageReasonDialog.vue';

export interface OutcomeSpec {
  readonly stageKey: string;
  readonly label: string;
  readonly variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  readonly reason?: OutcomeReason;
}

const props = defineProps<{
  campaignId: string;
  enrollmentId: string;
  outcomes: readonly OutcomeSpec[];
  currentStageKey?: string | null;
  size?: 'sm' | 'md';
}>();
const emit = defineEmits<{ done: [stageKey: string] }>();

const overrides = computed(() => Object.fromEntries(props.outcomes.flatMap((outcome) => (outcome.reason ? [[outcome.stageKey, outcome.reason]] : []))));
const move = useStageMove(() => props.campaignId, { reasons: overrides });
const labels = computed<Pick<PipelineStage, 'key' | 'label'>[]>(() => props.outcomes.map((outcome) => ({ key: outcome.stageKey, label: outcome.label })));

async function choose(stageKey: string) {
  if (await move.request(props.enrollmentId, stageKey)) emit('done', stageKey);
}
</script>

<template>
  <div v-if="move.allowed.value" class="flex flex-col gap-1">
    <div class="flex flex-wrap items-start gap-2">
      <Button
        v-for="outcome in outcomes"
        :key="outcome.stageKey"
        :variant="outcome.variant ?? 'secondary'"
        :size="size ?? 'md'"
        :disabled="currentStageKey === outcome.stageKey || (move.pending.value && move.asking.value === null)"
        :pending="move.pending.value && move.asking.value === null"
        @click="choose(outcome.stageKey)"
      >
        {{ outcome.label }}
      </Button>
    </div>
    <ActionError v-if="!move.asking.value" :error="move.error.value" />
    <StageReasonDialog :move="move" :stages="labels" />
  </div>
</template>
