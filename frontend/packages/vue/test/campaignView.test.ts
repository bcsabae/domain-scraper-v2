import { describe, expect, it } from 'vitest';
import { outcomeReasonsOf } from '../src';

describe('outcomeReasonsOf', () => {
  it('reads the configured reasons and ignores malformed entries', () => {
    expect(
      outcomeReasonsOf({
        presets: [],
        outcome_reasons: {
          disqualified: { title: 'Why?', required: true, choices: ['Too small', 3, 'No fit'] },
          alternative: { label: 'What instead?' },
          broken: 'not an object',
        },
      }),
    ).toEqual({
      disqualified: { title: 'Why?', required: true, choices: ['Too small', 'No fit'] },
      alternative: { label: 'What instead?' },
    });
  });

  it('is empty without a view or reasons', () => {
    expect(outcomeReasonsOf(null)).toEqual({});
    expect(outcomeReasonsOf({ presets: [] })).toEqual({});
    expect(outcomeReasonsOf([])).toEqual({});
  });
});
