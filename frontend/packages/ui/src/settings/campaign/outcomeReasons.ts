import type { Json, ViewRow } from '@crm/core';

export const OUTCOME_REASONS_KEY = 'outcome_reasons';

export interface OutcomeReasonRow {
  stage_key: string;
  title: string;
  label: string;
  required: boolean;
  choices: string;
}

type JsonObject = { [key: string]: Json | undefined };

const isObject = (value: Json | null | undefined): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: Json | undefined) => (typeof value === 'string' ? value : '');

export function readOutcomeReasons(view: Json | null | undefined): OutcomeReasonRow[] {
  const reasons = isObject(view) ? view[OUTCOME_REASONS_KEY] : undefined;
  if (!isObject(reasons)) return [];
  return Object.entries(reasons)
    .filter((entry): entry is [string, JsonObject] => isObject(entry[1]))
    .map(([stage_key, reason]) => ({
      stage_key,
      title: text(reason.title),
      label: text(reason.label),
      required: reason.required === true,
      choices: (Array.isArray(reason.choices) ? reason.choices.filter((c): c is string => typeof c === 'string') : []).join('\n'),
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
