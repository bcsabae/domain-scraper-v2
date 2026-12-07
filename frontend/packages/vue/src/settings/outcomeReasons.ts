import type { Json, ViewRow } from '@crm/core';
import { outcomeReasonsOf } from '../campaign/campaignView';

export interface OutcomeReasonRow {
  stage_key: string;
  title: string;
  label: string;
  required: boolean;
  choices: string;
}

export function readOutcomeReasons(view: Json | null | undefined): OutcomeReasonRow[] {
  return Object.entries(outcomeReasonsOf(view)).map(([stage_key, reason]) => ({
    stage_key,
    title: reason.title ?? '',
    label: reason.label ?? '',
    required: reason.required === true,
    choices: (reason.choices ?? []).join('\n'),
  }));
}

export function blankOutcomeReason(stageKey: string): OutcomeReasonRow {
  return { stage_key: stageKey, title: '', label: '', required: false, choices: '' };
}

function choicesOf(row: OutcomeReasonRow): string[] {
  return [...new Set(row.choices.split('\n').map((choice) => choice.trim()).filter(Boolean))];
}

export function outcomeReasonsValue(rows: readonly OutcomeReasonRow[]): Record<string, Json> {
  return Object.fromEntries(
    rows.map((row) => {
      const choices = choicesOf(row);
      return [
        row.stage_key,
        {
          ...(row.title.trim() ? { title: row.title.trim() } : {}),
          ...(row.label.trim() ? { label: row.label.trim() } : {}),
          ...(row.required ? { required: true } : {}),
          ...(choices.length ? { choices } : {}),
        },
      ];
    }),
  );
}

export function isOutcomeStage(stage: Pick<ViewRow<'stages'>, 'kind' | 'is_automatic'>, isStart: boolean): boolean {
  return !stage.is_automatic && !isStart && (stage.kind === 'lost' || stage.kind === 'open');
}
