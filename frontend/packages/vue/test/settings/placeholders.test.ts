import { describe, expect, it } from 'vitest';
import { fillTemplate, invalidPlaceholders, unfilledPlaceholders, placeholdersIn } from '../../src';
import { leadPlaceholderValues, placeholderText } from '../../src/settings/placeholders';

describe('placeholders', () => {
  it('finds valid names, spaces allowed, once each', () => {
    expect(placeholdersIn('Hi {{ name }} and {{name}}', '{{brand_name}} {{Bad-One}}')).toEqual(['brand_name', 'name']);
  });

  it('finds what the server would refuse', () => {
    expect(invalidPlaceholders('{{Brand-Name}} {{ ok }} {{}}', '{{1x}}')).toEqual(['{{Brand-Name}}', '{{}}', '{{1x}}']);
  });

  it('writes values as text and treats blanks as missing', () => {
    expect(placeholderText(12500000)).toBe('12500000');
    expect(placeholderText(true)).toBe('true');
    expect(placeholderText('  ')).toBeNull();
    expect(placeholderText(null)).toBeNull();
    expect(placeholderText(undefined)).toBeNull();
  });

  it('merges lead data in the documented order, later sources winning', () => {
    const values = leadPlaceholderValues({
      company: { name: 'Shop Ltd', tax_no: '123', domain: 'shop.example', attributes: { brand: 'Shop', role: 'company role' } },
      crawlStatus: 'done',
      contact: { full_name: 'Bea', email: 'bea@shop.example', role: 'CEO', attributes: { nickname: 'B' } },
      enrollmentAttributes: { brand: 'Campaign brand' },
      sender: { display_name: null, email: 'anna@agency.example' },
    });
    expect(values).toEqual({
      name: 'Shop Ltd',
      tax_no: '123',
      crawl_status: 'done',
      brand: 'Campaign brand',
      role: 'CEO',
      full_name: 'Bea',
      email: 'bea@shop.example',
      nickname: 'B',
      sender_email: 'anna@agency.example',
    });
  });

  it('fills a text and marks the missing parts', () => {
    expect(fillTemplate('Dear {{ full_name }}, {{brand}}!', { full_name: 'Bea' })).toEqual([
      { text: 'Dear ' },
      { placeholder: 'full_name', value: 'Bea' },
      { text: ', ' },
      { placeholder: 'brand', value: null },
      { text: '!' },
    ]);
    expect(unfilledPlaceholders(['brand', 'full_name', 'sender_name'], { full_name: 'Bea', sender_name: '' })).toEqual(['brand', 'sender_name']);
  });
});
