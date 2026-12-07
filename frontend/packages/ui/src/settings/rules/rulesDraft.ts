import type { Json, ViewRow } from '@crm/core';
import { toBuilder } from './conditionModel';

export interface RuleRow {
  stage_key: string;
  outcome_reason: string;
  condition: Json;
  asJson: boolean;
}

export function rulesToDraft(rules: readonly ViewRow<'qualification_rules'>[], stages: readonly ViewRow<'stages'>[]): RuleRow[] {
  const keyById = new Map(stages.map((stage) => [stage.id, stage.key ?? '']));
  return rules.map((rule) => ({
    stage_key: keyById.get(rule.stage_id) ?? '',
    outcome_reason: rule.outcome_reason ?? '',
    condition: rule.condition,
    asJson: toBuilder(rule.condition) === null,
  }));
}

export function blankRule(): RuleRow {
  return { stage_key: '', outcome_reason: '', condition: {}, asJson: false };
}

export function rulesPayload(rules: readonly RuleRow[]): Json {
  return rules.map((rule) => ({
    condition: rule.condition,
    stage_key: rule.stage_key,
    ...(rule.outcome_reason.trim() ? { outcome_reason: rule.outcome_reason.trim() } : {}),
  }));
}

export function rulesComparable(rules: readonly RuleRow[]): string {
  return JSON.stringify(rulesPayload(rules));
}
