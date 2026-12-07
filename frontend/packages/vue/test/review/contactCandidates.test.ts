import { describe, expect, it } from 'vitest';
import { contactCandidates } from '../../src';
import { editDistanceAtMostOne, normalizePhone, sameEmail } from '../../src/review/contactCandidates';

const extracts = {
  contacts: [
    { email: 'partner@bank-example.com', page_url: 'https://shop.example/impresszum' },
    { email: 'Kovacs.Anna@shop.example', page_url: 'https://shop.example/kapcsolat' },
    { email: 'kovacs.anna@shop.example.', page_url: 'https://shop.example/rolunk' },
    { email: 'bela@other-mail.example', page_url: 'https://shop.example/' },
  ],
  generic_contacts: [
    { email: 'info@shop.example', page_url: 'https://shop.example/impresszum' },
    { email: 'info@sohp.example', page_url: 'https://shop.example/' },
  ],
  'xx.phones': [
    { phone: '+36 30 123 4567', page_url: 'https://shop.example/kapcsolat' },
    { phone: '+3612345678', page_url: 'https://shop.example/impresszum' },
    { phone: '+3612345678', page_url: 'https://shop.example/' },
  ],
  page_content: { home: ['text'] },
};

describe('contact candidates', () => {
  const candidates = contactCandidates({
    contacts: [],
    primaryContactId: null,
    extracts,
    ownDomains: ['www.shop.example'],
    noiseDomains: ['bank-example.com'],
  });

  it('puts own-domain personal emails first, then generic, then other domains, then phones, then noise', () => {
    expect(candidates.map((c) => c.email ?? c.phone)).toEqual([
      'kovacs.anna@shop.example',
      'info@shop.example',
      'bela@other-mail.example',
      '+3612345678',
      'partner@bank-example.com',
    ]);
  });

  it('marks own domain and personal addresses', () => {
    const anna = candidates[0];
    expect(anna).toMatchObject({ ownDomain: true, personal: true, noise: false });
    expect(candidates[1]).toMatchObject({ ownDomain: true, personal: false });
  });

  it('gives an own-domain person the only phone found on the same page', () => {
    expect(candidates[0]?.phone).toBe('+36301234567');
    expect(candidates.find((c) => c.email === 'bela@other-mail.example')?.phone).toBeNull();
    expect(candidates.filter((c) => c.phone === '+36301234567')).toHaveLength(1);
  });

  it('merges case, trailing-dot and one-letter domain typos into one entry', () => {
    expect(candidates[0]?.variants).toEqual([]);
    expect(candidates[1]?.variants).toEqual(['info@sohp.example']);
    expect(candidates.filter((c) => c.email?.startsWith('kovacs.anna'))).toHaveLength(1);
  });

  it('flags noise domains and patterns', () => {
    expect(candidates.find((c) => c.email === 'partner@bank-example.com')?.noise).toBe(true);
    const withPattern = contactCandidates({ contacts: [], primaryContactId: null, extracts, ownDomains: ['shop.example'], noisePatterns: [/^bela@/] });
    expect(withPattern.find((c) => c.email === 'bela@other-mail.example')?.noise).toBe(true);
  });

  it('keeps existing contacts, primary first, and merges the crawl copy into them', () => {
    const list = contactCandidates({
      contacts: [
        { id: 'c1', kind: 'generic', email: 'info@shop.example', full_name: null, phone_e164: null, role: null, archived_at: null },
        { id: 'c2', kind: 'person', email: 'kovacs.anna@shop.example', full_name: 'Kovács Anna', phone_e164: '+36301234567', role: 'CEO', archived_at: null },
        { id: 'c3', kind: 'person', email: 'old@shop.example', full_name: 'Old', phone_e164: null, role: null, archived_at: '2026-01-01' },
      ],
      primaryContactId: 'c1',
      extracts,
      ownDomains: ['shop.example'],
    });
    expect(list[0]).toMatchObject({ contactId: 'c1', isPrimary: true });
    expect(list[1]).toMatchObject({ contactId: 'c2', name: 'Kovács Anna', pageUrl: 'https://shop.example/kapcsolat' });
    expect(list.some((c) => c.email === 'old@shop.example')).toBe(false);
    expect(list.filter((c) => c.email === 'kovacs.anna@shop.example')).toHaveLength(1);
  });

  it('does not merge short, different names', () => {
    expect(sameEmail('anna@shop.example', 'anne@shop.example')).toBe(false);
    expect(sameEmail('kovacs.anna@shop.example', 'kovacs.ana@shop.example')).toBe(true);
  });

  it('merges domain typos only outside the top-level domain', () => {
    expect(sameEmail('info@shop.hu', 'info@shop.hr')).toBe(false);
    expect(sameEmail('info@shop.hu', 'info@shpo.hu')).toBe(true);
  });

  it('measures one-edit distance', () => {
    expect(editDistanceAtMostOne('example', 'exmaple')).toBe(true);
    expect(editDistanceAtMostOne('example', 'exampl')).toBe(true);
    expect(editDistanceAtMostOne('example', 'sample')).toBe(false);
    expect(normalizePhone(' +36 (1) 234-5678 ')).toBe('+3612345678');
  });

  it('is empty without data', () => {
    expect(contactCandidates({ contacts: null, primaryContactId: null, extracts: null, ownDomains: [] })).toEqual([]);
  });
});
