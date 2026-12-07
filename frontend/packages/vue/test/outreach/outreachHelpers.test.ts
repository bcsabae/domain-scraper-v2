import { describe, expect, it } from 'vitest';
import { dealTotals } from '../../src/outreach/deals';
import { nextWorkingMorning } from '../../src/outreach/messages';

describe('next working morning', () => {
  it.each([
    ['a Monday', new Date(2026, 11, 7, 15, 30), '2026-12-08T09:00'],
    ['a Friday', new Date(2026, 11, 11, 8, 0), '2026-12-14T09:00'],
    ['a Saturday', new Date(2026, 11, 12, 10, 0), '2026-12-14T09:00'],
    ['a Sunday', new Date(2026, 11, 13, 23, 59), '2026-12-14T09:00'],
    ['the last day of the year', new Date(2026, 11, 31, 12, 0), '2027-01-01T09:00'],
  ])('is the next weekday at 09:00 after %s', (_when, now, expected) => {
    expect(nextWorkingMorning(now)).toBe(expected);
  });
});

describe('deal totals', () => {
  it('sums values per currency and skips deals without a value', () => {
    expect(
      dealTotals([
        { value: 100, currency: 'EUR' },
        { value: null, currency: 'EUR' },
        { value: 50, currency: 'HUF' },
        { value: 25, currency: 'EUR' },
        { value: 10, currency: null },
      ]),
    ).toEqual([
      { currency: 'EUR', value: 125 },
      { currency: 'HUF', value: 50 },
      { currency: null, value: 10 },
    ]);
  });
});
