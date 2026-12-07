import { describe, expect, it } from 'vitest';
import { timelineAuthor, timelineSummary, type TimelineLabelLookup } from '../../src/company/companyText';
import { labeledField } from '../../src/parts/companyFieldLabels';

describe('company texts', () => {
  it('summarises timeline entries without raw job errors', () => {
    expect(timelineSummary({ type: 'note', payload: { text: 'Called' } })).toBe('Called');
    expect(timelineSummary({ type: 'enrollment.stage_changed', payload: { from_stage_key: 'new', to_stage_key: 'qualified', reason: null } })).toBe('Moved from new to qualified');
    expect(timelineSummary({ type: 'fields.changed', payload: { source: 'manual', changes: { brand_name: {} } } })).toBe('Changed brand_name (Edited)');
    expect(timelineSummary({ type: 'deal.closed', payload: { won: false, reason: 'budget' } })).toBe('Deal lost (budget)');
    expect(timelineSummary({ type: 'job.dead', payload: { last_error: 'Traceback: secret host 10.0.0.1' } })).toBe('A background job gave up');
    expect(timelineSummary({ type: 'custom.thing', payload: {} })).toBe('custom.thing');
  });

  it('uses stage and field labels, the campaign pipeline first, and built-in labels before keys', () => {
    const lookup: TimelineLabelLookup = {
      stageLabel: (key, campaignId) => (key === 'qualified' ? (campaignId === 'camp-2' ? 'Ready to contact' : 'Qualified') : null),
      fieldLabel: (key, entity) => (key === 'brand_name' && entity === 'company' ? 'Brand' : null),
    };
    const move = { from_stage_key: 'strong_x', to_stage_key: 'qualified', campaign_id: 'camp-2', reason: 'Fits' };
    expect(timelineSummary({ type: 'enrollment.stage_changed', payload: move }, lookup)).toBe('Moved from strong_x to Ready to contact (Fits)');
    expect(timelineSummary({ type: 'enrollment.created', payload: { stage_key: 'qualified' } }, lookup)).toBe('Added to a campaign in Qualified');
    const changes = { entity: 'company', source: 'registry', changes: { brand_name: {}, tax_no: {}, custom_x: {} } };
    expect(timelineSummary({ type: 'fields.changed', payload: changes }, lookup)).toBe('Changed Brand, Tax number, custom_x (Registry)');
    expect(timelineSummary({ type: 'fields.changed', payload: { entity: 'contact', changes: { full_name: {}, email: {} } } }, lookup)).toBe('Changed Name, Email');
  });

  it('names the author by member email, falls back to a teammate, and names automatic actors', () => {
    const emails = (id: string | null | undefined) => (id === 'u1' ? 'anna@team.example' : null);
    expect(timelineAuthor({ actor_kind: 'user', actor_user_id: 'u1' }, emails)).toBe('anna@team.example');
    expect(timelineAuthor({ actor_kind: 'user', actor_user_id: 'gone' }, emails)).toBe('A teammate');
    expect(timelineAuthor({ actor_kind: 'enricher', actor_user_id: null }, emails)).toBe('Automatic');
  });

  it('labels built-in company fields in the UI and keeps defined labels', () => {
    expect(labeledField({ key: 'tax_no', label: null, type: 'text', options: {}, builtIn: true }).label).toBe('Tax number');
    expect(labeledField({ key: 'brand_name', label: 'Brand', type: 'text', options: {}, builtIn: false }).label).toBe('Brand');
  });
});
