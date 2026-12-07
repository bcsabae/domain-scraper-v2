import { render, screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { CrmError, toCrmError } from '@crm/core';
import { ActionError, formatDate, formatDateTime, formatNumber, jobErrorText, Select, TruncatedNotice } from '../src';

describe('formatters', () => {
  it('format dates, date-times and numbers the same way everywhere', () => {
    expect(formatDate('2026-12-07', 'en-US')).toBe('Dec 7, 2026');
    expect(formatDateTime('2026-12-07T10:30:00', 'en-US')).toBe('Dec 7, 2026, 10:30 AM');
    expect(formatNumber(1234567, { locale: 'en-US' })).toBe('1,234,567');
    expect(formatNumber(1200, { locale: 'en-US', currency: 'EUR' })).toBe('€1,200');
  });

  it('give nothing for empty or broken values', () => {
    expect(formatDate(null)).toBeNull();
    expect(formatDateTime('not a date')).toBeNull();
    expect(formatNumber(null)).toBeNull();
    expect(formatNumber(Number.NaN)).toBeNull();
  });
});

describe('job error texts', () => {
  it('map known worker codes and never pass raw text through', () => {
    expect(jobErrorText('mailbox_reauth_required: token expired at 10:00')).toBe('The mailbox must be connected again.');
    expect(jobErrorText('Traceback (most recent call last): secret.internal:5432')).not.toContain('secret');
    expect(jobErrorText('weird_unknown_code')).toBe('It failed for a reason the app cannot show. Try again, or check the settings.');
    expect(jobErrorText(null)).toBeNull();
  });
});

describe('ActionError', () => {
  it('shows only the user text of a server error', () => {
    render(ActionError, { props: { error: toCrmError({ code: '23514', message: 'new row for relation "x" violates check constraint "y"' }), variant: 'box' } });
    expect(screen.getByRole('alert').textContent).toBe('This cannot be done with these values.');
  });

  it('adds the documented details in the box', () => {
    render(ActionError, { props: { error: toCrmError({ code: '22023', message: 'invalid_profile_config', details: 'preferred_budget' }), variant: 'box' } });
    expect(screen.getByRole('alert').textContent).toContain('Details: preferred_budget');
  });

  it('renders nothing without an error', () => {
    const { container } = render(ActionError, { props: { error: null } });
    expect(container.textContent).toBe('');
    render(ActionError, { props: { error: new CrmError('invalid', 'client', 'campaign_required') } });
    expect(screen.getByRole('alert').textContent).toBe('Choose a campaign first.');
  });
});

describe('Select', () => {
  it('lists the options after an optional placeholder and reports the choice', async () => {
    const { emitted } = render(Select, { props: { modelValue: '', options: [{ value: 'a', label: 'Alpha' }], placeholder: 'Choose…' }, attrs: { 'aria-label': 'Pick' } });
    const select = screen.getByRole('combobox', { name: 'Pick' }) as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['Choose…', 'Alpha']);
    select.value = 'a';
    select.dispatchEvent(new Event('change'));
    expect(emitted('update:modelValue')).toEqual([['a']]);
  });
});

describe('TruncatedNotice', () => {
  it('says how many of how many are shown', () => {
    render(TruncatedNotice, { props: { shown: 1000, total: 1500, noun: 'leads' } });
    expect(screen.getByRole('status').textContent?.replace(/\s+/g, ' ').trim()).toBe(`Showing the first ${(1000).toLocaleString()} of ${(1500).toLocaleString()} leads.`);
  });
});
