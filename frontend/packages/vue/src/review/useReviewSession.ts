import { computed, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue';
import type { Filter } from '@crm/core';
import { combineReads } from '../combineReads';
import type { OutcomeReasons } from '../campaign/campaignView';
import { useCampaignStages } from '../campaign/useCampaignStages';
import { useStageMove } from '../campaign/useStageMove';
import { isTriageStage, type PipelineStage } from '../pipeline';
import { DEFAULT_REVIEW_KEYS, useReviewShortcuts, type ReviewAction, type ReviewKeys } from './useKeyboardShortcuts';
import { useLeadCursor, type CursorLead } from './useLeadCursor';
import { useUnsavedGuard, type UnsavedSource } from './useUnsavedGuard';

export type ReviewOutcome = Extract<ReviewAction, 'qualify' | 'disqualify' | 'alternative'>;

export type ReviewOutcomes = Readonly<Partial<Record<ReviewOutcome, string>>>;

export const REVIEW_OUTCOME_ORDER: readonly ReviewOutcome[] = ['qualify', 'disqualify', 'alternative'];

export type ReviewScope = 'triage' | 'all';

export interface ReviewSessionOptions {
  readonly campaignId: MaybeRefOrGetter<string | null | undefined>;
  readonly outcomes: MaybeRefOrGetter<ReviewOutcomes>;
  readonly unsaved: UnsavedSource;
  readonly scope?: MaybeRefOrGetter<ReviewScope>;
  readonly requiresContact?: MaybeRefOrGetter<readonly string[]>;
  readonly filters?: MaybeRefOrGetter<readonly Filter<'campaign_board'>[]>;
  readonly startId?: MaybeRefOrGetter<string | null | undefined>;
  readonly reasons?: MaybeRefOrGetter<OutcomeReasons | null | undefined>;
  readonly keys?: MaybeRefOrGetter<ReviewKeys>;
}

export interface ReviewDecision {
  readonly id: number;
  readonly lead: CursorLead;
  readonly stageKey: string;
  readonly stage: PipelineStage | null;
  readonly undo: (() => Promise<boolean>) | null;
}

export interface ContactMissing {
  readonly lead: CursorLead;
  readonly stageKey: string;
  readonly stage: PipelineStage | null;
}

export function triageStageIds(stages: readonly PipelineStage[]): string[] {
  return stages.filter(isTriageStage).map((stage) => stage.id);
}

export function useReviewSession(options: ReviewSessionOptions) {
  const pipeline = useCampaignStages(options.campaignId);
  const scope = computed<ReviewScope>(() => toValue(options.scope) ?? 'triage');
  const scopeFilters = computed<Filter<'campaign_board'>[]>(() =>
    scope.value === 'all' ? [] : [{ column: 'stage_id', op: 'in', value: triageStageIds(pipeline.stages.value) }],
  );
  const leadCursor = useLeadCursor({
    campaignId: options.campaignId,
    filters: () => [...scopeFilters.value, ...(toValue(options.filters) ?? [])],
    enabled: () => scope.value === 'all' || pipeline.loaded.value,
    ...(options.startId === undefined ? {} : { startId: options.startId }),
  });
  const queueReads = combineReads(leadCursor, pipeline);
  const cursor = { ...leadCursor, ...queueReads };
  const stageMove = useStageMove(options.campaignId, options.reasons === undefined ? {} : { reasons: options.reasons });
  const guard = useUnsavedGuard(options.unsaved);
  const lead = computed(() => cursor.current.value);
  const lastDecision = shallowRef<ReviewDecision | null>(null);
  const contactMissing = shallowRef<ContactMissing | null>(null);
  let decisions = 0;

  const stageOf = (stageKey: string) => pipeline.stages.value.find((stage) => stage.key === stageKey) ?? null;
  const needsContact = (stageKey: string) => (toValue(options.requiresContact) ?? []).includes(stageKey);

  watch(
    () => [lead.value?.id, lead.value?.contact_id],
    () => {
      contactMissing.value = null;
    },
  );

  const undoOf = (previous: CursorLead) => {
    const stageKey = previous.stage_key;
    if (!stageKey) return null;
    return () =>
      stageMove.move(previous.id, stageKey, previous.outcome_reason).then(
        () => true,
        () => false,
      );
  };

  async function decide(stageKey: string): Promise<boolean> {
    const current = lead.value;
    if (!current || stageMove.pending.value) return false;
    if (needsContact(stageKey) && !current.contact_id) {
      contactMissing.value = { lead: current, stageKey, stage: stageOf(stageKey) };
      return false;
    }
    contactMissing.value = null;
    const advance = cursor.beforeOutcome(current.id);
    const moved = await stageMove.request(current.id, stageKey);
    if (!moved) return false;
    advance();
    lastDecision.value = { id: ++decisions, lead: current, stageKey, stage: stageOf(stageKey), undo: undoOf(current) };
    return true;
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

  const keys = computed<ReviewKeys>(() => toValue(options.keys) ?? DEFAULT_REVIEW_KEYS);

  useReviewShortcuts(actions, keys, {
    enabled: () => stageMove.asking.value === null && !guard.open.value,
  });

  return {
    cursor,
    lead,
    stages: pipeline.stages,
    scope,
    outcomes: computed<ReviewOutcomes>(() => toValue(options.outcomes)),
    keys,
    stageMove,
    unsaved: guard,
    actions,
    decide,
    lastDecision: computed(() => lastDecision.value),
    contactMissing: computed(() => contactMissing.value),
  };
}

export type ReviewSession = ReturnType<typeof useReviewSession>;
