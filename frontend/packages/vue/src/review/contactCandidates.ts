import type { Json } from '@crm/core';
import { asArray, asObject, asText, isWebUrl } from './json';

export interface ContactCandidate {
  readonly key: string;
  readonly email: string | null;
  readonly phone: string | null;
  readonly name: string | null;
  readonly role: string | null;
  readonly pageUrl: string | null;
  readonly contactId: string | null;
  readonly isPrimary: boolean;
  readonly personal: boolean;
  readonly ownDomain: boolean;
  readonly noise: boolean;
  readonly variants: readonly string[];
}

export interface CandidateSources {
  readonly contacts: Json | null | undefined;
  readonly primaryContactId: string | null | undefined;
  readonly extracts: Json | null | undefined;
  readonly ownDomains: readonly string[];
  readonly noiseDomains?: readonly string[];
  readonly noisePatterns?: readonly RegExp[];
}

const GENERIC_EXTRACT_KEY = 'generic_contacts';
const NEAR_DUPLICATE_MIN_LENGTH = 6;

interface Draft {
  email: string | null;
  phone: string | null;
  name: string | null;
  role: string | null;
  pageUrl: string | null;
  contactId: string | null;
  personal: boolean;
  variants: string[];
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase().replace(/\.+$/, '');
}

export function normalizePhone(phone: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  return phone.trim().startsWith('+') ? `+${digits}` : digits;
}

function emailDomain(email: string): string {
  return email.slice(email.lastIndexOf('@') + 1);
}

export function normalizeDomain(domain: string): string {
  return domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
}

function onDomain(domain: string, of: string): boolean {
  return domain === of || domain.endsWith(`.${of}`);
}

export function editDistanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

function existingDrafts(contacts: Json | null | undefined): Draft[] {
  return asArray(contacts).flatMap((entry) => {
    const contact = asObject(entry);
    const id = asText(contact.id);
    if (!id || asText(contact.archived_at)) return [];
    const email = asText(contact.email);
    const name = asText(contact.full_name);
    return [
      {
        email: email ? normalizeEmail(email) : null,
        phone: asText(contact.phone_e164),
        name,
        role: asText(contact.role),
        pageUrl: null,
        contactId: id,
        personal: !!name || contact.kind === 'person',
        variants: [],
      },
    ];
  });
}

interface Found {
  readonly value: string;
  readonly pageUrl: string | null;
  readonly key: string;
}

function foundEntries(extracts: Json | null | undefined, field: 'email' | 'phone'): Found[] {
  return Object.entries(asObject(extracts)).flatMap(([key, value]) =>
    asArray(value).flatMap((entry) => {
      const item = asObject(entry);
      const found = asText(item[field]);
      return found ? [{ value: found, pageUrl: isWebUrl(item.page_url) ? item.page_url : null, key }] : [];
    }),
  );
}

function crawlEmailDrafts(extracts: Json | null | undefined): Draft[] {
  return foundEntries(extracts, 'email').map((found) => ({
    email: normalizeEmail(found.value),
    phone: null,
    name: null,
    role: null,
    pageUrl: found.pageUrl,
    contactId: null,
    personal: found.key !== GENERIC_EXTRACT_KEY,
    variants: [],
  }));
}

function crawlPhones(extracts: Json | null | undefined): Found[] {
  return foundEntries(extracts, 'phone').map((found) => ({ ...found, value: normalizePhone(found.value) }));
}

function attachPagePhones(drafts: Draft[], phones: readonly Found[], ownDomains: readonly string[]): Set<string> {
  const used = new Set<string>();
  for (const draft of drafts) {
    if (draft.contactId || !draft.personal || draft.phone || !draft.pageUrl || !isOwnDomain(draft.email, ownDomains)) continue;
    const onPage = [...new Set(phones.filter((p) => p.pageUrl === draft.pageUrl).map((p) => p.value))];
    const only = onPage.length === 1 ? onPage[0] : undefined;
    if (!only) continue;
    draft.phone = only;
    used.add(only);
  }
  return used;
}

function isOwnDomain(email: string | null, ownDomains: readonly string[]): boolean {
  return email !== null && ownDomains.some((own) => onDomain(emailDomain(email), own));
}

function preferred(a: Draft, b: Draft, ownDomains: readonly string[]): [Draft, Draft] {
  const rank = (d: Draft) => (d.contactId ? 0 : isOwnDomain(d.email, ownDomains) ? 1 : 2);
  return rank(b) < rank(a) ? [b, a] : [a, b];
}

function localPart(email: string): string {
  return email.slice(0, email.lastIndexOf('@'));
}

function splitTld(domain: string): [string, string] {
  const dot = domain.lastIndexOf('.');
  return dot < 0 ? [domain, ''] : [domain.slice(0, dot), domain.slice(dot + 1)];
}

function domainTypo(a: string, b: string): boolean {
  const [nameA, tldA] = splitTld(a);
  const [nameB, tldB] = splitTld(b);
  return tldA === tldB && editDistanceAtMostOne(nameA, nameB);
}

export function sameEmail(a: string, b: string): boolean {
  if (a === b) return true;
  const [localA, localB, domainA, domainB] = [localPart(a), localPart(b), emailDomain(a), emailDomain(b)];
  if (localA === localB) return domainTypo(domainA, domainB);
  return domainA === domainB && Math.min(localA.length, localB.length) >= NEAR_DUPLICATE_MIN_LENGTH && editDistanceAtMostOne(localA, localB);
}

function mergeInto(keeper: Draft, other: Draft): void {
  keeper.phone ??= other.phone;
  keeper.name ??= other.name;
  keeper.role ??= other.role;
  keeper.pageUrl ??= other.pageUrl;
  keeper.personal ||= other.personal;
  const variant = other.email ?? other.phone;
  if (variant && variant !== keeper.email && variant !== keeper.phone && !keeper.variants.includes(variant)) keeper.variants.push(variant);
  for (const v of other.variants) if (!keeper.variants.includes(v)) keeper.variants.push(v);
}

function dedupe(drafts: readonly Draft[], ownDomains: readonly string[]): Draft[] {
  const kept: Draft[] = [];
  for (const draft of drafts) {
    const index = kept.findIndex((k) =>
      draft.email && k.email ? sameEmail(draft.email, k.email) : !draft.email && !k.email && !!draft.phone && draft.phone === k.phone,
    );
    const existing = index >= 0 ? kept[index] : undefined;
    if (!existing) {
      kept.push({ ...draft, variants: [...draft.variants] });
      continue;
    }
    const [keeper, other] = preferred(existing, draft, ownDomains);
    const merged = { ...keeper, variants: [...keeper.variants] };
    mergeInto(merged, other);
    kept[index] = merged;
  }
  return kept;
}

function isNoise(draft: Draft, noiseDomains: readonly string[], noisePatterns: readonly RegExp[]): boolean {
  const domain = draft.email ? emailDomain(draft.email) : null;
  if (domain && noiseDomains.some((n) => onDomain(domain, normalizeDomain(n)))) return true;
  return [draft.email, draft.phone].some((value) => value !== null && noisePatterns.some((p) => p.test(value)));
}

function sortKey(c: ContactCandidate): number[] {
  return [c.isPrimary ? 0 : 1, c.noise ? 1 : 0, c.email ? (c.ownDomain ? 0 : 1) : 2, c.personal ? 0 : 1, c.contactId ? 0 : 1];
}

function compareKeys(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function contactCandidates(sources: CandidateSources): ContactCandidate[] {
  const ownDomains = sources.ownDomains.map(normalizeDomain).filter((d) => d !== '');
  const phones = crawlPhones(sources.extracts);
  const emailDrafts = [...existingDrafts(sources.contacts), ...crawlEmailDrafts(sources.extracts)];
  const attached = attachPagePhones(emailDrafts, phones, ownDomains);
  const knownPhones = new Set(emailDrafts.flatMap((d) => (d.phone ? [normalizePhone(d.phone)] : [])));
  const phoneDrafts: Draft[] = phones
    .filter((p) => !attached.has(p.value) && !knownPhones.has(p.value))
    .map((p) => ({ email: null, phone: p.value, name: null, role: null, pageUrl: p.pageUrl, contactId: null, personal: false, variants: [] }));
  return dedupe([...emailDrafts, ...phoneDrafts], ownDomains)
    .map((d, index) => ({
      key: d.contactId ?? d.email ?? d.phone ?? `candidate-${index}`,
      email: d.email,
      phone: d.phone,
      name: d.name,
      role: d.role,
      pageUrl: d.pageUrl,
      contactId: d.contactId,
      isPrimary: !!d.contactId && d.contactId === sources.primaryContactId,
      personal: d.personal,
      ownDomain: isOwnDomain(d.email, ownDomains),
      noise: isNoise(d, sources.noiseDomains ?? [], sources.noisePatterns ?? []),
      variants: d.variants,
    }))
    .map((candidate, index) => ({ candidate, index }))
    .sort((a, b) => compareKeys(sortKey(a.candidate), sortKey(b.candidate)) || a.index - b.index)
    .map(({ candidate }) => candidate);
}
