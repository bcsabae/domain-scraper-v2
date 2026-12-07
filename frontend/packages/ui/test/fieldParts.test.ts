import { fireEvent, render, screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import type { Json } from '@crm/core';
import { FactSource, FieldInput, FieldValue } from '../src';
import { formatFieldValue, parseFieldInput } from '../src/parts/fieldFormat';

const def = (type: string, options: { [key: string]: Json } = {}) => ({ type, options, label: 'Field' });

describe('field formatting', () => {
  it.each([
    ['boolean', true, 'Yes'],
    ['boolean', false, 'No'],
    ['number', 12500, '12,500'],
    ['date', '2026-12-07', 'Dec 7, 2026'],
    ['text', 'Példa', 'Példa'],
    ['select', 'warm', 'warm'],
    ['text', null, '—'],
  ] as const)('%s %o reads as %s', (type, value, text) => {
    expect(formatFieldValue(type, value, 'en-US')).toBe(text);
  });

  it.each([
    ['number', '12 500,5', { ok: true, value: 12500.5 }],
    ['number', 'abc', { ok: false, reason: 'Enter a number.' }],
    ['url', 'https://example.hu', { ok: true, value: 'https://example.hu' }],
    ['url', 'example.hu', { ok: false, reason: 'Enter a full address starting with http:// or https://.' }],
    ['date', '2026-12-07', { ok: true, value: '2026-12-07' }],
    ['date', '2026-02-30', { ok: false, reason: 'Enter a date.' }],
    ['text', '   ', { ok: true, value: null }],
    ['text', ' Brand ', { ok: true, value: 'Brand' }],
  ] as const)('%s input %o parses to %o', (type, text, parsed) => {
    expect(parseFieldInput(type, text)).toEqual(parsed);
  });
});

describe('FieldValue', () => {
  it('shows a url as a safe link', () => {
    render(FieldValue, { props: { definition: def('url'), value: 'https://example.hu/termek' } });
    const link = screen.getByRole('link', { name: 'https://example.hu/termek' });
    expect(link.getAttribute('rel')).toContain('noopener');
  });

  it('does not link a non-http value', () => {
    render(FieldValue, { props: { definition: def('url'), value: 'javascript:alert(1)' } });
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('shows an empty value as a dash', () => {
    render(FieldValue, { props: { definition: def('number'), value: null } });
    expect(screen.getByText('—')).toBeTruthy();
  });
});

describe('FieldInput', () => {
  it('emits a number for a number field and an error for text', async () => {
    const { emitted } = render(FieldInput, { props: { definition: def('number'), modelValue: null } });
    const input = screen.getByLabelText('Field');
    await fireEvent.update(input, '42');
    await fireEvent.update(input, 'lots');
    expect(emitted('update:modelValue')).toEqual([[42]]);
    expect(screen.getByRole('alert').textContent).toBe('Enter a number.');
  });

  it('emits booleans and null for a boolean field', async () => {
    const { emitted } = render(FieldInput, { props: { definition: def('boolean'), modelValue: null } });
    const select = screen.getByLabelText('Field');
    await fireEvent.update(select, 'true');
    await fireEvent.update(select, '');
    expect(emitted('update:modelValue')).toEqual([[true], [null]]);
  });

  it('offers the choices of a select field', async () => {
    const { emitted } = render(FieldInput, { props: { definition: def('select', { choices: ['cold', 'warm'] }), modelValue: 'cold' } });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['—', 'cold', 'warm']);
    await fireEvent.update(screen.getByLabelText('Field'), 'warm');
    expect(emitted('update:modelValue')).toEqual([['warm']]);
  });

  it('follows a new value from outside', async () => {
    const { rerender } = render(FieldInput, { props: { definition: def('text'), modelValue: 'Old' } });
    await rerender({ modelValue: 'New' });
    expect((screen.getByLabelText('Field') as HTMLInputElement).value).toBe('New');
  });
});

describe('FactSource', () => {
  it('shows the value with its source', () => {
    render(FactSource, { props: { definition: def('text'), fact: { value: 'Példa Kft.', source: 'registry', source_url: 'https://e-beszamolo.example/1' } } });
    expect(screen.getByText('Példa Kft.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Registry' }).getAttribute('href')).toBe('https://e-beszamolo.example/1');
  });
});
