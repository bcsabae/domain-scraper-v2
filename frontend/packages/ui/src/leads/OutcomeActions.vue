<script setup lang="ts">
import ActionButton from '../parts/ActionButton.vue';

export interface OutcomeReason {
  readonly title?: string;
  readonly label?: string;
  readonly required?: boolean;
  readonly choices?: readonly string[];
}

export interface OutcomeSpec {
  readonly stageKey: string;
  readonly label: string;
  readonly variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  readonly reason?: OutcomeReason;
}

defineProps<{ enrollmentId: string; outcomes: readonly OutcomeSpec[]; currentStageKey?: string | null; size?: 'sm' | 'md' }>();
const emit = defineEmits<{ done: [stageKey: string] }>();
</script>

<template>
  <div class="flex flex-wrap items-start gap-2">
    <ActionButton
      v-for="outcome in outcomes"
      :key="outcome.stageKey"
      action="move_stage"
      :args="{ p_enrollment_id: enrollmentId, p_stage_key: outcome.stageKey }"
      :reason="
        outcome.reason
          ? {
              arg: 'p_reason',
              title: outcome.reason.title ?? outcome.label,
              label: outcome.reason.label,
              required: outcome.reason.required,
              choices: outcome.reason.choices,
              submitLabel: outcome.label,
            }
          : undefined
      "
      :variant="outcome.variant ?? 'secondary'"
      :size="size ?? 'md'"
      :disabled="currentStageKey === outcome.stageKey"
      @done="emit('done', outcome.stageKey)"
    >
      {{ outcome.label }}
    </ActionButton>
  </div>
</template>
