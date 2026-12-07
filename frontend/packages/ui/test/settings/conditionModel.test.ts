import { render } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import type { Json } from '@crm/core';
import { fromBuilder, testProblem, toBuilder } from '@crm/vue';
import { parseTestValue } from '../../../vue/src/settings/conditionModel';
import { ConditionBuilder } from '../../src';

const STORED: readonly Json[] = [
  {},
  { field: 'revenue', op: 'gte', value: 100000000 },
  { all: [{ field: 'revenue', op: 'gte', value: 1 }] },
  { any: [{ field: 'has_cart', op: 'eq', value: true }, { field: 'engine', op: 'exists' }] },
  { all: [{ field: 'crawl_status', op: 'in', value: ['failed', 'empty'] }, { field: 'name', op: 'contains', value: ' shop ' }] },
  { field: 'n', op: 'in', value: [1, 2.5] },
];

const JSON_ONLY: readonly Json[] = [
  { any: [] },
  { all: [] },
  { all: [{ any: [{ field: 'a', op: 'exists' }] }] },
  { not: { field: 'a', op: 'exists' } },
  { field: 'a', op: 'contains', value: { b: 1 } },
  { field: 'a', op: 'in', value: ['x,y'] },
  { field: 'a', op: 'in', value: [''] },
  { field: 'a', op: 'in', value: [' x'] },
  { field: 'a', op: 'in', value: [1, 'one'] },
  { field: ' a', op: 'eq', value: 1 },
  { field: '', op: 'exists' },
  { field: 'a', op: 'exists', value: 1 },
  { all: [], any: [] },
];

describe('the condition form model', () => {
  it('reads empty, single, grouped and any conditions', () => {
    expect(toBuilder({})).toEqual({ match: 'all', tests: [], grouped: false });
    expect(toBuilder({ field: 'revenue', op: 'gte', value: 100 })).toEqual({
      match: 'all',
      tests: [{ field: 'revenue', op: 'gte', type: 'number', text: '100' }],
      grouped: false,
    });
    expect(toBuilder({ any: [{ field: 'has_cart', op: 'eq', value: true }, { field: 'engine', op: 'exists' }] })).toEqual({
      match: 'any',
      tests: [
        { field: 'has_cart', op: 'eq', type: 'boolean', text: 'true' },
        { field: 'engine', op: 'exists', type: 'text', text: '' },
      ],
      grouped: true,
    });
  });

  it('leaves conditions the form cannot show unchanged to the JSON editor', () => {
    for (const condition of JSON_ONLY) expect(toBuilder(condition), JSON.stringify(condition)).toBeNull();
  });

  it('round-trips every condition it accepts, keeping a bare test bare and a group grouped', () => {
    for (const condition of STORED) expect(fromBuilder(toBuilder(condition)!), JSON.stringify(condition)).toEqual(condition);
  });

  it('loading a stored condition into the form emits nothing', () => {
    for (const condition of STORED) {
      const { emitted, unmount } = render(ConditionBuilder, { props: { modelValue: condition, fields: [], label: 'Condition' } });
      expect(emitted('update:modelValue'), JSON.stringify(condition)).toBeUndefined();
      unmount();
    }
  });

  it('names what is wrong with a test', () => {
    expect(testProblem({ field: '', op: 'exists', type: 'text', text: '' })).toBe('field_required');
    expect(testProblem({ field: 'revenue', op: 'gt', type: 'number', text: 'lots' })).toBe('number_expected');
    expect(testProblem({ field: 'has_cart', op: 'eq', type: 'boolean', text: '' })).toBe('yes_or_no_expected');
    expect(testProblem({ field: 'a', op: 'in', type: 'text', text: ' , ' })).toBe('list_required');
    expect(parseTestValue({ field: 'a', op: 'eq', type: 'text', text: '5' })).toEqual({ ok: true, value: '5' });
  });
});
