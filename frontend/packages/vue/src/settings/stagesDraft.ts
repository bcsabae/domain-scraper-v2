import { asObject, type ViewRow, type Json } from '@crm/core';
import { STAGE_KINDS, type StageKind } from '../pipeline';
import type { PipelineKind } from './settingsViews';

export interface StageRow {
  key: string;
  label: string;
  kind: StageKind;
  is_automatic: boolean;
  saved: boolean;
}

export interface PipelineDraft {
  name: string;
  kind: PipelineKind;
  stages: StageRow[];
}

const STAGE_KEY = /^[a-z][a-z0-9_]{0,62}$/;

export function pipelineToDraft(pipeline: ViewRow<'pipelines'> | null, stages: readonly ViewRow<'stages'>[]): PipelineDraft {
  return {
    name: pipeline?.name ?? '',
    kind: pipeline?.kind === 'sales' ? 'sales' : 'outreach',
    stages: stages
      .filter((stage) => stage.key)
      .map((stage) => ({
        key: stage.key as string,
        label: stage.label,
        kind: (STAGE_KINDS as readonly string[]).includes(stage.kind) ? (stage.kind as StageKind) : 'open',
        is_automatic: stage.is_automatic,
        saved: true,
      })),
  };
}

export function blankStage(): StageRow {
  return { key: '', label: '', kind: 'open', is_automatic: false, saved: false };
}

export type StageKeyProblem = 'key_format' | 'key_twice';
export type PipelineProblem = 'name_required' | 'no_stages' | 'stage_keys';
export type PipelineWarning = 'no_open_stage' | 'sales_needs_won_and_lost';

export function stageKeyError(stages: readonly StageRow[], index: number): StageKeyProblem | null {
  const key = stages[index]?.key ?? '';
  if (!STAGE_KEY.test(key)) return 'key_format';
  if (stages.findIndex((stage) => stage.key === key) !== index) return 'key_twice';
  return null;
}

export function pipelineErrors(draft: PipelineDraft, isNew: boolean): PipelineProblem[] {
  const errors: PipelineProblem[] = [];
  if (isNew && !draft.name.trim()) errors.push('name_required');
  if (draft.stages.length === 0) errors.push('no_stages');
  if (draft.stages.some((_, index) => stageKeyError(draft.stages, index))) errors.push('stage_keys');
  return errors;
}

export function pipelineWarnings(draft: PipelineDraft): PipelineWarning[] {
  const kinds = new Set(draft.stages.map((stage) => stage.kind));
  const warnings: PipelineWarning[] = [];
  if (draft.stages.length && !kinds.has('open')) warnings.push('no_open_stage');
  if (draft.kind === 'sales' && (!kinds.has('won') || !kinds.has('lost'))) warnings.push('sales_needs_won_and_lost');
  return warnings;
}

export function removedStageKeys(draft: PipelineDraft, saved: readonly ViewRow<'stages'>[]): string[] {
  const kept = new Set(draft.stages.map((stage) => stage.key));
  return saved.map((stage) => stage.key).filter((key): key is string => !!key && !kept.has(key));
}

export function campaignsUsingKeys(campaigns: readonly Pick<ViewRow<'campaigns'>, 'name' | 'settings'>[], keys: readonly string[]): string[] {
  const wanted = new Set(keys);
  return campaigns
    .filter((campaign) => {
      return Object.entries(asObject(campaign.settings)).some(([name, value]) => name.startsWith('stage_on_') && typeof value === 'string' && wanted.has(value));
    })
    .map((campaign) => campaign.name);
}

export function pipelineValues(draft: PipelineDraft, pipelineId: string | null): Record<string, Json> {
  return {
    ...(pipelineId ? { id: pipelineId } : { kind: draft.kind }),
    name: draft.name.trim(),
    stages: draft.stages.map((stage) => ({ key: stage.key, label: stage.label.trim() || stage.key, kind: stage.kind, is_automatic: stage.is_automatic })),
  };
}
