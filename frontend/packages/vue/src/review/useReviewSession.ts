import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import type { Filter } from '@crm/core';
import type { OutcomeReasons } from '../campaign/campaignView';
import { useStageMove } from '../campaign/useStageMove';
import { DEFAULT_REVIEW_KEYS, useReviewShortcuts, type ReviewAction, type ReviewKeys } from './useKeyboardShortcuts';
import { useLeadCursor } from './useLeadCursor';
import { useUnsavedGuard, type UnsavedSource } from './useUnsavedGuard';

export type ReviewOutcome = Extract<ReviewAction, 'qualify' | 'disqualify' | 'alternative'>;

export type ReviewOutcomes = Readonly<Partial<Record<ReviewOutcome, string>>>;

export interface ReviewSessionOptions {
  readonly campaignId: MaybeRefOrGetter<string | null | undefined>;
  readonly outcomes: MaybeRefOrGetter<ReviewOutcomes>;
  readonly unsaved: UnsavedSource;
  readonly filters?: MaybeRefOrGetter<readonly Filter<'campaign_board'>[]>;
  readonly startId?: MaybeRefOrGetter<string | null | undefined>;
  readonly reasons?: MaybeRefOrGetter<OutcomeReasons | null | undefined>;
  readonly keys?: MaybeRefOrGetter<ReviewKeys>;
}

export function useReviewSession(options: ReviewSessionOptions) {
  const cursor = useLeadCursor({
    campaignId: options.campaignId,
    ...(options.filters === undefined ? {} : { filters: options.filters }),
    ...(options.startId === undefined ? {} : { startId: options.startId }),
  });
  const stageMove = useStageMove(options.campaignId, options.reasons === undefined ? {} : { reasons: options.reasons });
  const guard = useUnsavedGuard(options.unsaved);
  const lead = computed(() => cursor.current.value);

  async function decide(stageKey: string): Promise<boolean> {
    const current = lead.value;
    if (!current || stageMove.pending.value) return false;
    const advance = cursor.beforeOutcome(current.id);
    const moved = await stageMove.request(current.id, stageKey);
    if (moved) advance();
    return moved;
  }

  const outcome = (name: ReviewOutcome) => {
    const stageKey = toValue(options.outcomes)[name];
    return stageKey ? () => guard.guard(() => void decide(stageKey)) : undefined;
  };

  const actions = computed<Partial<Record<ReviewAction, () => void>>>(() => ({
    qualify: outcome('qualify'),
    disqualify: outcome('disqualify'),
    alternative: outcome('alternative'),
    next: () => guard.guard(cursor.next),
    previous: () => guard.guard(cursor.previous),
  }));

  useReviewShortcuts(actions, () => toValue(options.keys) ?? DEFAULT_REVIEW_KEYS, {
    enabled: () => stageMove.asking.value === null && !guard.open.value,
  });

  return { cursor, lead, stageMove, unsaved: guard, actions, decide };
}
