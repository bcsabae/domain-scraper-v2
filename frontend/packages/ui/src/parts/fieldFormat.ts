import type { Json } from '@crm/core';
import type { FieldType } from '@crm/vue';

export const EMPTY_TEXT = '—';

export function formatFieldValue(type: FieldType, value: Json | undefined, locale?: string): string {
  if (value === null || value === undefined || value === '') return EMPTY_TEXT;
  switch (type) {
    case 'boolean':
      return value === true ? 'Yes' : value === false ? 'No' : String(value);
    case 'number':
      return typeof value === 'number' ? new Intl.NumberFormat(locale).format(value) : String(value);
    case 'date': {
      const date = typeof value === 'string' ? new Date(value) : null;
      return date && !Number.isNaN(date.getTime()) ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(date) : String(value);
    }
    default:
      return typeof value === 'string' ? value : JSON.stringify(value);
  }
}

export function inputText(type: FieldType, value: Json | undefined): string {
  if (value === null || value === undefined) return '';
  if (type === 'date' && typeof value === 'string') return value.slice(0, 10);
  return typeof value === 'string' ? value : String(value);
}

function isCalendarDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

export type ParsedInput = { readonly ok: true; readonly value: Json } | { readonly ok: false; readonly reason: string };

export function parseFieldInput(type: FieldType, text: string): ParsedInput {
  const trimmed = text.trim();
  if (trimmed === '') return { ok: true, value: null };
  switch (type) {
    case 'number': {
      const number = Number(trimmed.replace(/\s/g, '').replace(',', '.'));
      return Number.isFinite(number) ? { ok: true, value: number } : { ok: false, reason: 'Enter a number.' };
    }
    case 'url':
      return /^https?:\/\/\S+$/i.test(trimmed) ? { ok: true, value: trimmed } : { ok: false, reason: 'Enter a full address starting with http:// or https://.' };
    case 'date':
      return isCalendarDate(trimmed) ? { ok: true, value: trimmed } : { ok: false, reason: 'Enter a date.' };
    default:
      return { ok: true, value: trimmed };
  }
}

export const SOURCE_LABELS: Readonly<Record<string, string>> = {
  manual: 'Edited',
  derived: 'Derived',
  registry: 'Registry',
  ai: 'AI',
  crawl: 'Website',
  form: 'Form',
};

export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source;
}
