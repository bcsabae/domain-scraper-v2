import { describe, expect, it } from 'vitest';
import { timelineSummary } from '../../src/company/companyText';
import { labeledField } from '../../src/parts/companyFieldLabels';

describe('company texts', () => {
  it('summarises timeline entries without raw job errors', () => {
    expect(timelineSummary({ type: 'note', payload: { text: 'Called' } })).toBe('Called');
    expect(timelineSummary({ type: 'enrollment.stage_changed', payload: { from_stage_key: 'new', to_stage_key: 'qualified', reason: null } })).toBe('Moved from new to qualified');
    expect(timelineSummary({ type: 'fields.changed', payload: { source: 'manual', changes: { brand_name: {} } } })).toBe('Changed brand_name (manual)');
    expect(timelineSummary({ type: 'deal.closed', payload: { won: false, reason: 'budget' } })).toBe('Deal lost (budget)');
    expect(timelineSummary({ type: 'job.dead', payload: { last_error: 'Traceback: secret host 10.0.0.1' } })).toBe('A background job gave up');
    expect(timelineSummary({ type: 'custom.thing', payload: {} })).toBe('custom.thing');
  });

  it('labels built-in company fields in the UI and keeps defined labels', () => {
    expect(labeledField({ key: 'tax_no', label: null, type: 'text', options: {}, builtIn: true }).label).toBe('Tax number');
    expect(labeledField({ key: 'brand_name', label: 'Brand', type: 'text', options: {}, builtIn: false }).label).toBe('Brand');
  });
});
