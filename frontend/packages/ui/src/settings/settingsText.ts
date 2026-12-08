import type {
  CampaignProblem,
  PipelineProblem,
  PipelineWarning,
  SequenceWarning,
  SignalProblem,
  StageKeyProblem,
  StepProblem,
  TemplateProblem,
  TestProblem,
} from '@crm/vue';

export const CAMPAIGN_PROBLEMS: Readonly<Record<CampaignProblem, string>> = {
  name_required: 'Give the campaign a name.',
  pipeline_required: 'Choose a pipeline.',
  sender_required: 'Choose a sender.',
  delay_not_whole: 'Enter a whole number of minutes, 0 or more.',
};

export const STAGE_KEY_PROBLEMS: Readonly<Record<StageKeyProblem, string>> = {
  key_format: 'Lowercase letters, digits and _, starting with a letter.',
  key_twice: 'This key is used twice.',
};

export const PIPELINE_PROBLEMS: Readonly<Record<PipelineProblem, string>> = {
  name_required: 'Give the pipeline a name.',
  no_stages: 'Add at least one stage.',
  stage_keys: 'Fix the stage keys.',
};

export const PIPELINE_WARNINGS: Readonly<Record<PipelineWarning, string>> = {
  no_open_stage: 'Without an open stage the pipeline cannot take new leads or deals.',
  sales_needs_won_and_lost: 'A sales pipeline needs a won and a lost stage to close deals.',
};

export const SIGNAL_PROBLEMS: Readonly<Record<SignalProblem, string>> = {
  name_required: 'Give the signal a name.',
  field_key_format: 'Lowercase letters, digits and _, starting with a letter.',
};

export const STEP_PROBLEMS: Readonly<Record<StepProblem, string>> = {
  delay_not_whole: 'Enter a whole number of days, 0 or more.',
  template_required: 'Choose a template.',
};

export const SEQUENCE_WARNINGS: Readonly<Record<SequenceWarning, string>> = {
  first_step_not_email: 'Start with an email step: the first step is only ever drafted by hand, as an email.',
};

export const TEST_PROBLEMS: Readonly<Record<TestProblem, string>> = {
  field_required: 'Choose a field.',
  number_expected: 'Enter a number.',
  yes_or_no_expected: 'Choose yes or no.',
  list_required: 'Enter at least one value, separated by commas.',
};

export const WEBHOOK_URL_PROBLEM = 'Use a public https:// address.';

export function templateProblemText(problem: TemplateProblem | undefined, part: 'key' | 'subject' | 'body'): string | null {
  if (!problem) return null;
  switch (problem.code) {
    case 'key_format':
      return 'Lowercase letters, digits, _ and -, starting with a letter or digit.';
    case 'text_required':
      return part === 'subject' ? 'Write a subject.' : 'Write the text.';
    case 'invalid_placeholders':
      return `Not a valid placeholder: ${problem.placeholders.join(', ')}. Use lowercase names such as {{first_name}}.`;
  }
}

export const CAMPAIGN_STATUS_LABELS: Readonly<Record<'active' | 'paused' | 'finished', string>> = { active: 'Active', paused: 'Paused', finished: 'Finished' };
