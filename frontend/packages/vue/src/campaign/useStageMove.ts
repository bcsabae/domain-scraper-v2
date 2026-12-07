import { computed, shallowRef, toValue, type MaybeRefOrGetter } from 'vue';
import type { RpcArgs } from '@crm/core';
import { useAction } from '../useAction';
import { useBulkAction } from '../useBulkAction';
import { outcomeReasonsOf, type OutcomeReason, type OutcomeReasons } from './campaignView';
import { useCampaign } from './useCampaign';

export interface StageMoveOptions {
  readonly reasons?: MaybeRefOrGetter<OutcomeReasons | null | undefined>;
}

export interface ReasonRequest {
  readonly enrollmentId: string;
  readonly stageKey: string;
  readonly reason: OutcomeReason;
}

export interface StageMoveTarget {
  readonly enrollmentId: string;
  readonly stageKey: string;
  readonly reason?: string | null;
}

interface Waiting extends ReasonRequest {
  readonly settle: (moved: boolean) => void;
}

export function stageMoveArgs(enrollmentId: string, stageKey: string, reason?: string | null): RpcArgs<'move_stage'> {
  return { p_enrollment_id: enrollmentId, p_stage_key: stageKey, ...(reason ? { p_reason: reason } : {}) };
}

export function useStageMove(campaignId: MaybeRefOrGetter<string | null | undefined>, options: StageMoveOptions = {}) {
  const campaign = useCampaign(campaignId);
  const reasons = computed<OutcomeReasons>(() => ({ ...outcomeReasonsOf(campaign.row.value?.view), ...toValue(options.reasons) }));
  const single = useAction('move_stage');
  const bulk = useBulkAction('move_stage');
  const waiting = shallowRef<Waiting | null>(null);

  const reasonFor = (stageKey: string): OutcomeReason | null => reasons.value[stageKey] ?? null;

  const move = (enrollmentId: string, stageKey: string, reason?: string | null) => single.run(stageMoveArgs(enrollmentId, stageKey, reason));

  const moveAndReport = (enrollmentId: string, stageKey: string, reason?: string | null) =>
    move(enrollmentId, stageKey, reason).then(
      () => true,
      () => false,
    );

  function cancel() {
    const current = waiting.value;
    waiting.value = null;
    current?.settle(false);
  }

  function request(enrollmentId: string, stageKey: string): Promise<boolean> {
    cancel();
    single.reset();
    const reason = reasonFor(stageKey);
    if (!reason) return moveAndReport(enrollmentId, stageKey);
    return new Promise<boolean>((settle) => {
      waiting.value = { enrollmentId, stageKey, reason, settle };
    });
  }

  async function answer(reason: string | null): Promise<void> {
    const current = waiting.value;
    if (!current) return;
    const moved = await moveAndReport(current.enrollmentId, current.stageKey, reason);
    if (!moved || waiting.value !== current) return;
    waiting.value = null;
    current.settle(true);
  }

  return {
    reasons,
    reasonFor,
    move,
    request,
    asking: computed<ReasonRequest | null>(() => waiting.value),
    answer,
    cancel,
    pending: single.pending,
    error: single.error,
    allowed: single.allowed,
    reset: single.reset,
    moveMany: (enrollmentIds: readonly string[], stageKey: string, reason?: string | null) =>
      bulk.run(enrollmentIds.map((id) => stageMoveArgs(id, stageKey, reason))),
    moveEach: (targets: readonly StageMoveTarget[]) => bulk.run(targets.map((target) => stageMoveArgs(target.enrollmentId, target.stageKey, target.reason))),
    bulk,
  };
}

export type StageMove = ReturnType<typeof useStageMove>;
