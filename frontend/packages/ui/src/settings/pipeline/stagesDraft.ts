import type { Json, ViewRow } from '@crm/core';
import type { PipelineKind } from '@crm/vue';

export type StageKind = 'open' | 'won' | 'lost';
export const STAGE_KINDS: readonly StageKind[] = ['open', 'won', 'lost'];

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

export function stageKeyError(stages: readonly StageRow[], index: number): string | null {
  const key = stages[index]?.key ?? '';
  if (!STAGE_KEY.test(key)) return 'Lowercase letters, digits and _, starting with a letter.';
  if (stages.findIndex((stage) => stage.key === key) !== index) return 'This key is used twice.';
  return null;
}

export function pipelineErrors(draft: PipelineDraft, isNew: boolean): string[] {
  const errors: string[] = [];
  if (isNew && !draft.name.trim()) errors.push('Give the pipeline a name.');
  if (draft.stages.length === 0) errors.push('Add at least one stage.');
  if (draft.stages.some((_, index) => stageKeyError(draft.stages, index))) errors.push('Fix the stage keys.');
  return errors;
}

export function pipelineWarnings(draft: PipelineDraft): string[] {
  const kinds = new Set(draft.stages.map((stage) => stage.kind));
  const warnings: string[] = [];
  if (draft.stages.length && !kinds.has('open')) warnings.push('Without an open stage the pipeline cannot take new leads or deals.');
  if (draft.kind === 'sales' && (!kinds.has('won') || !kinds.has('lost'))) warnings.push('A sales pipeline needs a won and a lost stage to close deals.');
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
      const settings = campaign.settings as Record<string, Json> | null;
      return Object.entries(settings ?? {}).some(([name, value]) => name.startsWith('stage_on_') && typeof value === 'string' && wanted.has(value));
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
