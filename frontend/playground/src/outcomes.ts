import type { ReviewOutcomes } from '@crm/vue';
import type { OutcomeSpec } from '@crm/ui';

export const REVIEW_OUTCOMES = { qualify: 'qualified', disqualify: 'disqualified', alternative: 'alternative_services' } as const satisfies ReviewOutcomes;

export const OUTCOME_BUTTONS: readonly OutcomeSpec[] = [
  { stageKey: REVIEW_OUTCOMES.qualify, label: 'Qualify', variant: 'primary' },
  { stageKey: REVIEW_OUTCOMES.disqualify, label: 'Disqualify', variant: 'danger' },
  { stageKey: REVIEW_OUTCOMES.alternative, label: 'Alternative services' },
];
