import { describe, expect, it } from 'vitest';
import { toCrmError } from '@crm/core';

const SETTINGS_CODES = [
  'pipeline_kind_mismatch',
  'invalid_send_mode',
  'invalid_campaign_status',
  'unknown_campaign_stage',
  'invalid_campaign_settings',
  'invalid_pipeline',
  'invalid_stage_key',
  'invalid_stage_kind',
  'invalid_stage_automatic',
  'pipeline_kind_immutable',
  'stage_in_use',
  'invalid_condition',
  'template_required',
  'invalid_delay',
  'invalid_step_channel',
  'invalid_template_key',
  'template_text_required',
  'invalid_placeholder',
  'invalid_suppression',
  'invalid_profile_config',
  'default_scrape_profile_required',
  'invalid_signal',
  'invalid_signal_target',
  'field_key_required',
  'invalid_field_key',
  'signal_field_must_be_boolean_company_field',
  'invalid_url',
  'unknown_event',
  'invalid_secret_ref',
  'invalid_workspace_settings',
  'enricher_provider_required',
];

describe('settings error messages', () => {
  it('has a sentence for every documented configuration refusal', () => {
    for (const reason of SETTINGS_CODES) {
      expect(toCrmError({ code: '22023', message: reason }).userMessage, reason).not.toBe('This cannot be done with these values.');
    }
  });
});
