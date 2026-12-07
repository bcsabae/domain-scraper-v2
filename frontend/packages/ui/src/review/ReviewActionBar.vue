<script setup lang="ts">
import { computed, watch } from 'vue';
import { REVIEW_OUTCOME_ORDER, useNotices, type ReviewDecision, type ReviewOutcome, type ReviewSession } from '@crm/vue';
import Badge from '../primitives/Badge.vue';
import Button from '../primitives/Button.vue';
import ActionError from '../parts/ActionError.vue';
import { contactMissingText, decisionText, leadName, undoFailedText, undoneText } from './reviewText';

const DEFAULT_LABELS: Readonly<Record<ReviewOutcome, string>> = { qualify: 'Qualify', disqualify: 'Disqualify', alternative: 'Alternative services' };
const VARIANTS = { qualify: 'primary', disqualify: 'danger', alternative: 'secondary' } as const;

const props = withDefaults(defineProps<{ session: ReviewSession; labels?: Partial<Record<ReviewOutcome, string>> }>(), { labels: () => ({}) });

const notices = useNotices();
const lead = computed(() => props.session.lead.value);
const name = computed(() => (lead.value ? leadName(lead.value) : ''));
const moving = computed(() => props.session.stageMove.pending.value && !props.session.stageMove.asking.value);

const buttons = computed(() =>
  REVIEW_OUTCOME_ORDER.flatMap((outcome) => {
    const stageKey = props.session.outcomes.value[outcome];
    const run = props.session.actions.value[outcome];
    if (!stageKey || !run) return [];
    const current = lead.value?.stage_key === stageKey;
    return [
      {
        outcome,
        run,
        current,
        label: `${props.labels[outcome] ?? DEFAULT_LABELS[outcome]} (${props.session.keys.value[outcome].toUpperCase()})`,
        variant: current ? ('secondary' as const) : VARIANTS[outcome],
      },
    ];
  }),
);

async function undo(decision: ReviewDecision, run: () => Promise<boolean>) {
  const done = await run();
  notices.show(done ? { text: undoneText(decision), tone: 'info' } : { text: undoFailedText(decision), tone: 'danger' });
}

watch(
  () => props.session.lastDecision.value,
  (decision) => {
    if (!decision) return;
    const run = decision.undo;
    notices.show({ text: decisionText(decision), ...(run ? { action: { label: 'Undo', run: () => undo(decision, run) } } : {}) });
  },
);
</script>

<template>
  <div v-if="lead" class="flex flex-col gap-2" aria-label="Review actions" role="group">
    <div class="flex items-center gap-2">
      <div class="flex min-w-0 flex-1 items-center gap-2">
        <span class="min-w-0 truncate font-semibold" :title="name">{{ name }}</span>
        <Badge class="shrink-0" :title="lead.outcome_reason ?? undefined" data-testid="stage-chip">{{ lead.stage_label }}</Badge>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <Button size="sm" :disabled="!session.cursor.hasPrevious.value" @click="session.actions.value.previous?.()">Previous</Button>
        <Button size="sm" :disabled="!session.cursor.hasNext.value" @click="session.actions.value.next?.()">Next</Button>
        <Button
          v-for="button in buttons"
          :key="button.outcome"
          size="sm"
          :variant="button.variant"
          :class="button.current ? 'opacity-60' : ''"
          :data-current="button.current || undefined"
          :title="button.current ? 'This lead is already in this stage.' : undefined"
          :disabled="moving"
          @click="button.run()"
        >{{ button.label }}</Button>
        <slot />
      </div>
    </div>
    <p v-if="session.contactMissing.value" role="alert" class="rounded-md border border-warning/60 bg-warning/10 px-3 py-2 text-sm">
      {{ contactMissingText(session.contactMissing.value) }}
    </p>
    <ActionError v-if="!session.stageMove.asking.value" :error="session.stageMove.error.value" variant="block" />
  </div>
</template>
