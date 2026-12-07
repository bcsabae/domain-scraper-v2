import { toValue, type MaybeRefOrGetter } from 'vue';
import type { CrmError } from '@crm/core';
import { useNotices, useStageMove, type NoticeTone, type OutcomeReasons, type PipelineStage, type StageMoveTarget } from '@crm/vue';
import { movedBackNotice, movedLeadNotice, undoFailedNotice } from './notices';

export interface LeadBefore {
  readonly id: string;
  readonly name?: string | null;
  readonly stageKey: string | null;
  readonly reason?: string | null;
}

export interface LeadMovesOptions {
  readonly stages: MaybeRefOrGetter<readonly Pick<PipelineStage, 'key' | 'label'>[]>;
  readonly reasons?: MaybeRefOrGetter<OutcomeReasons | null | undefined>;
}

function undoTargets(leads: readonly LeadBefore[]): StageMoveTarget[] {
  return leads.flatMap((lead) => (lead.stageKey ? [{ enrollmentId: lead.id, stageKey: lead.stageKey, reason: lead.reason ?? null }] : []));
}

export function useLeadMoves(campaignId: MaybeRefOrGetter<string | null | undefined>, options: LeadMovesOptions) {
  const move = useStageMove(campaignId, options.reasons === undefined ? {} : { reasons: options.reasons });
  const notices = useNotices();

  const stageLabel = (stageKey: string) => toValue(options.stages).find((stage) => stage.key === stageKey)?.label ?? stageKey;

  async function undo(leads: readonly LeadBefore[]) {
    const targets = undoTargets(leads);
    const result = await move.moveEach(targets).catch((error: CrmError) => ({ done: 0, failed: [{ error }], stoppedBy: null }));
    const problem = result.stoppedBy ?? result.failed[0]?.error ?? null;
    if (problem) {
      notices.show({ text: undoFailedNotice(targets.length - result.done, problem.userMessage), tone: 'danger' });
      return;
    }
    notices.show({ text: movedBackNotice(result.done, leads[0]?.name), tone: 'info' });
  }

  function announce(leads: readonly LeadBefore[], text: string, tone: NoticeTone = 'success') {
    const undoable = undoTargets(leads).length > 0;
    notices.show({ text, tone, ...(undoable ? { action: { label: 'Undo', run: () => undo(leads) } } : {}) });
  }

  async function moveLead(lead: LeadBefore, stageKey: string): Promise<boolean> {
    if (!(await move.request(lead.id, stageKey))) return false;
    announce([lead], movedLeadNotice(lead.name, stageLabel(stageKey)));
    return true;
  }

  return { move, stageLabel, announce, moveLead, notices };
}

export type LeadMoves = ReturnType<typeof useLeadMoves>;
