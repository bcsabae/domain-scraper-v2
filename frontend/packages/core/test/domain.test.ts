import { describe, expect, it } from 'vitest';
import { isDomain, normalizeDomain } from '../src';

describe('domains, as the server reads them (private.normalize_domain, private.is_domain)', () => {
  it.each([
    [' HTTPS://www.Shop.hu/kapcsolat?x=1 ', 'shop.hu'],
    ['shop.hu:8080', 'shop.hu'],
    ['ftp://files.example.org#top', 'files.example.org'],
    ['www.www.example.com', 'www.example.com'],
  ])('normalises %s to %s', (input, expected) => {
    expect(normalizeDomain(input)).toBe(expected);
  });

  it.each([
    ['example.com', true],
    ['sub.example-shop.co.uk', true],
    ['localhost', false],
    ['printer.local', false],
    ['10.0.0.1', false],
    ['árvíztűrő.hu', false],
    ['nodot', false],
  ])('treats %s as a domain: %s', (input, expected) => {
    expect(isDomain(input)).toBe(expected);
  });
});
