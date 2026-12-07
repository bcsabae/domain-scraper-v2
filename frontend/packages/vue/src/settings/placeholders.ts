import type { Json } from '@crm/core';

const PLACEHOLDER = /\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/g;
const BRACED = /\{\{[^}]*\}\}/g;
const VALID_BRACED = /^\{\{\s*[a-z][a-z0-9_]*\s*\}\}$/;

export const COMPANY_PLACEHOLDERS = ['name', 'legal_name', 'country', 'tax_no', 'reg_no', 'phone', 'address', 'source'] as const;
export const CONTACT_PLACEHOLDERS = ['full_name', 'email', 'phone_e164', 'role'] as const;

export type TemplatePart = { readonly text: string } | { readonly placeholder: string; readonly value: string | null };

type Record_ = Readonly<Record<string, Json | undefined>>;

export interface LeadData {
  readonly company?: Record_ | null;
  readonly crawlStatus?: string | null;
  readonly contact?: Record_ | null;
  readonly enrollmentAttributes?: Json | null;
  readonly sender?: { readonly display_name: string | null; readonly email: string } | null;
}

export function placeholdersIn(...texts: readonly string[]): string[] {
  const names = new Set<string>();
  for (const text of texts) for (const match of text.matchAll(PLACEHOLDER)) names.add(match[1] as string);
  return [...names].sort();
}

export function invalidPlaceholders(...texts: readonly string[]): string[] {
  const bad = new Set<string>();
  for (const text of texts) for (const [braced] of text.matchAll(BRACED)) if (!VALID_BRACED.test(braced)) bad.add(braced);
  return [...bad];
}

export function placeholderText(value: Json | undefined): string | null {
  if (value === null || value === undefined) return null;
  const text = typeof value === 'string' ? value : typeof value === 'object' ? JSON.stringify(value) : String(value);
  return text.trim() === '' ? null : text;
}

function pick(record: Record_ | null | undefined, keys: readonly string[]): Record<string, Json | undefined> {
  return Object.fromEntries(keys.filter((key) => record && key in record).map((key) => [key, record?.[key]]));
}

function attributesOf(value: Json | null | undefined): Record<string, Json | undefined> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

export function leadPlaceholderValues(data: LeadData): Record<string, Json | undefined> {
  const sender = data.sender ? { sender_name: data.sender.display_name, sender_email: data.sender.email } : {};
  return {
    ...pick(data.company, COMPANY_PLACEHOLDERS),
    ...(data.crawlStatus ? { crawl_status: data.crawlStatus } : {}),
    ...attributesOf(data.company?.attributes),
    ...pick(data.contact, CONTACT_PLACEHOLDERS),
    ...attributesOf(data.contact?.attributes),
    ...attributesOf(data.enrollmentAttributes),
    ...Object.fromEntries(Object.entries(sender).filter(([, value]) => value !== null)),
  };
}

export function fillTemplate(text: string, values: Readonly<Record<string, Json | undefined>>): TemplatePart[] {
  const parts: TemplatePart[] = [];
  let last = 0;
  for (const match of text.matchAll(PLACEHOLDER)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    const name = match[1] as string;
    parts.push({ placeholder: name, value: placeholderText(values[name]) });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

export function unfilledPlaceholders(names: readonly string[], values: Readonly<Record<string, Json | undefined>>): string[] {
  return names.filter((name) => placeholderText(values[name]) === null);
}
