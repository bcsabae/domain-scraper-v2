import type { Json } from '@crm/core';

export const OUTCOME_REASONS_KEY = 'outcome_reasons';

export interface OutcomeReason {
  readonly title?: string;
  readonly label?: string;
  readonly required?: boolean;
  readonly choices?: readonly string[];
}

type JsonObject = { [key: string]: Json | undefined };

export const isJsonObject = (value: Json | null | undefined): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function readReason(value: JsonObject): OutcomeReason {
  const choices = Array.isArray(value.choices) ? value.choices.filter((c): c is string => typeof c === 'string') : [];
  return {
    ...(typeof value.title === 'string' && value.title ? { title: value.title } : {}),
    ...(typeof value.label === 'string' && value.label ? { label: value.label } : {}),
    ...(value.required === true ? { required: true } : {}),
    ...(choices.length ? { choices } : {}),
  };
}

export function outcomeReasonsOf(view: Json | null | undefined): Record<string, OutcomeReason> {
  const reasons = isJsonObject(view) ? view[OUTCOME_REASONS_KEY] : undefined;
  if (!isJsonObject(reasons)) return {};
  return Object.fromEntries(
    Object.entries(reasons)
      .filter((entry): entry is [string, JsonObject] => isJsonObject(entry[1] ?? null))
      .map(([stageKey, reason]) => [stageKey, readReason(reason)]),
  );
}
