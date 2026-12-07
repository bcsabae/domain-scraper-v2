import { asObject, asTexts, isJsonObject, type Json, type JsonObject } from '@crm/core';

export const OUTCOME_REASONS_KEY = 'outcome_reasons';
export const PRESETS_KEY = 'presets';

export interface OutcomeReason {
  readonly title?: string;
  readonly label?: string;
  readonly required?: boolean;
  readonly choices?: readonly string[];
}

export type OutcomeReasons = Readonly<Record<string, OutcomeReason>>;

function readReason(value: JsonObject): OutcomeReason {
  const choices = asTexts(value.choices);
  return {
    ...(typeof value.title === 'string' && value.title ? { title: value.title } : {}),
    ...(typeof value.label === 'string' && value.label ? { label: value.label } : {}),
    ...(value.required === true ? { required: true } : {}),
    ...(choices.length ? { choices } : {}),
  };
}

export function outcomeReasonsOf(view: Json | null | undefined): OutcomeReasons {
  return Object.fromEntries(
    Object.entries(asObject(asObject(view)[OUTCOME_REASONS_KEY]))
      .filter((entry): entry is [string, JsonObject] => isJsonObject(entry[1]))
      .map(([stageKey, reason]) => [stageKey, readReason(reason)]),
  );
}
