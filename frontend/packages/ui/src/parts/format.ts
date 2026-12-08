import { errorReasonOf, knownErrorText } from '@crm/core';

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;

function dateOf(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTime(value: string | null | undefined, locale?: string): string | null {
  const date = dateOf(value);
  return date ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date) : null;
}

export function formatShortDateTime(value: string | null | undefined, locale?: string): string | null {
  const date = dateOf(value);
  return date ? new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(date) : null;
}

export function formatDate(value: string | null | undefined, locale?: string): string | null {
  const date = dateOf(value);
  if (!date) return null;
  const timeZone = CALENDAR_DATE.test(value ?? '') ? 'UTC' : undefined;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', ...(timeZone ? { timeZone } : {}) }).format(date);
}

export interface NumberFormat {
  readonly locale?: string;
  readonly currency?: string | null;
}

export function formatNumber(value: number | null | undefined, format: NumberFormat = {}): string | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const style = format.currency ? { style: 'currency' as const, currency: format.currency, maximumFractionDigits: 0 } : {};
  return new Intl.NumberFormat(format.locale, style).format(value);
}

export const FAILED_WITHOUT_DETAILS = 'It failed for a reason the app cannot show. Try again, or check the settings.';

export function knownJobErrorText(raw: string | null | undefined): string | null {
  const reason = errorReasonOf(raw);
  return reason ? knownErrorText(reason) : null;
}

export function jobErrorText(raw: string | null | undefined): string | null {
  if (!raw) return null;
  return knownJobErrorText(raw) ?? FAILED_WITHOUT_DETAILS;
}
