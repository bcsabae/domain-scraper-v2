import { describe, expect, it } from 'vitest';
import * as api from '../src';

describe('the public API of @crm/core', () => {
  it('exports exactly these names, so a new export is a deliberate change', () => {
    expect(Object.keys(api).sort()).toMatchSnapshot();
  });
});
