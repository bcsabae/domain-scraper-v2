import type { Json, ViewRow } from '@crm/core';
import type { TemplateFamily, TemplateVersion } from './settingsViews';
import { wholeNumber } from './listEdit';

export type StepChannel = 'email' | 'call';

export interface StepRow {
  id: string | null;
  channel: StepChannel;
  delay_days: string;
  template_key: string;
  template_id: string | null;
}

export function stepsToDraft(steps: readonly ViewRow<'sequence_steps'>[], versions: readonly TemplateVersion[]): StepRow[] {
  const keyById = new Map(versions.map((version) => [version.id, version.key]));
  return steps.map((step) => ({
    id: step.id,
    channel: step.channel === 'call' ? 'call' : 'email',
    delay_days: String(step.delay_days),
    template_key: (step.template_id && keyById.get(step.template_id)) || '',
    template_id: step.template_id,
  }));
}

export function blankStep(channel: StepChannel): StepRow {
  return { id: null, channel, delay_days: '0', template_key: '', template_id: null };
}

export type StepProblem = 'delay_not_whole' | 'template_required';
export type SequenceWarning = 'first_step_not_email';

export function stepProblem(step: StepRow): StepProblem | null {
  if (wholeNumber(step.delay_days) === null) return 'delay_not_whole';
  if (step.channel === 'email' && !step.template_key) return 'template_required';
  return null;
}

export function sequenceWarnings(steps: readonly StepRow[]): SequenceWarning[] {
  return steps.length && steps[0]?.channel !== 'email' ? ['first_step_not_email'] : [];
}

function templateIdFor(step: StepRow, families: readonly TemplateFamily[]): string | null {
  const family = families.find((f) => f.key === step.template_key);
  if (!family) return null;
  if (step.template_id && family.versions.some((v) => v.id === step.template_id)) return step.template_id;
  return (family.active ?? family.versions[0])?.id ?? null;
}

export function stepsPayload(steps: readonly StepRow[], families: readonly TemplateFamily[]): Json {
  return steps.map((step) => ({
    ...(step.id ? { id: step.id } : {}),
    channel: step.channel,
    delay_days: wholeNumber(step.delay_days) ?? 0,
    ...(step.channel === 'email' ? { template_id: templateIdFor(step, families) } : {}),
  }));
}
