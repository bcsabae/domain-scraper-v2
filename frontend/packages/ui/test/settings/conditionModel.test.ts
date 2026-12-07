import { describe, expect, it } from 'vitest';
import { fromBuilder, parseTestValue, testProblem, toBuilder } from '../../src';

describe('the condition form model', () => {
  it('reads empty, single, all and any conditions', () => {
    expect(toBuilder({})).toEqual({ match: 'all', tests: [] });
    expect(toBuilder({ field: 'revenue', op: 'gte', value: 100 })).toEqual({ match: 'all', tests: [{ field: 'revenue', op: 'gte', type: 'number', text: '100' }] });
    expect(toBuilder({ any: [{ field: 'has_cart', op: 'eq', value: true }, { field: 'engine', op: 'exists' }] })).toEqual({
      match: 'any',
      tests: [
        { field: 'has_cart', op: 'eq', type: 'boolean', text: 'true' },
        { field: 'engine', op: 'exists', type: 'text', text: '' },
      ],
    });
    expect(toBuilder({ field: 'crawl_status', op: 'in', value: ['failed', 'empty'] })?.tests[0]).toEqual({ field: 'crawl_status', op: 'in', type: 'text', text: 'failed, empty' });
  });

  it('leaves conditions the form cannot show to the JSON editor', () => {
    expect(toBuilder({ all: [{ any: [{ field: 'a', op: 'exists' }] }] })).toBeNull();
    expect(toBuilder({ not: { field: 'a', op: 'exists' } })).toBeNull();
    expect(toBuilder({ field: 'a', op: 'contains', value: { b: 1 } })).toBeNull();
    expect(toBuilder({ field: 'a', op: 'in', value: ['x,y'] })).toBeNull();
    expect(toBuilder({ field: 'a', op: 'in', value: [1, 'one'] })).toBeNull();
    expect(toBuilder({ all: [], any: [] })).toBeNull();
  });

  it('writes typed values back and round-trips', () => {
    const conditions = [
      {},
      { field: 'revenue', op: 'gte', value: 100000000 },
      { any: [{ field: 'has_cart', op: 'eq', value: true }, { field: 'engine', op: 'exists' }] },
      { all: [{ field: 'crawl_status', op: 'in', value: ['failed', 'empty'] }, { field: 'name', op: 'contains', value: 'shop' }] },
    ];
    for (const condition of conditions) expect(fromBuilder(toBuilder(condition)!)).toEqual(condition);
    expect(fromBuilder({ match: 'all', tests: [{ field: 'n', op: 'in', type: 'number', text: '1, 2.5' }] })).toEqual({ field: 'n', op: 'in', value: [1, 2.5] });
  });

  it('names what is wrong with a test', () => {
    expect(testProblem({ field: '', op: 'exists', type: 'text', text: '' })).toBe('Choose a field.');
    expect(testProblem({ field: 'revenue', op: 'gt', type: 'number', text: 'lots' })).toBe('Enter a number.');
    expect(testProblem({ field: 'has_cart', op: 'eq', type: 'boolean', text: '' })).toBe('Choose yes or no.');
    expect(testProblem({ field: 'a', op: 'in', type: 'text', text: ' , ' })).toBe('Enter at least one value, separated by commas.');
    expect(parseTestValue({ field: 'a', op: 'eq', type: 'text', text: '5' })).toEqual({ ok: true, value: '5' });
  });
});
