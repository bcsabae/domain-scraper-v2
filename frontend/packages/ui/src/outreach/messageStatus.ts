import { CrmError } from '@crm/core';
import type { BadgeTone } from '../primitives/Badge.vue';

export interface MessageStatusLook {
  readonly tone: BadgeTone;
  readonly label: string;
}

const STATUS_LOOKS: Readonly<Record<string, MessageStatusLook>> = {
  draft: { tone: 'neutral', label: 'Draft' },
  approved: { tone: 'info', label: 'Approved' },
  scheduled: { tone: 'info', label: 'Scheduled' },
  sent: { tone: 'success', label: 'Sent' },
  received: { tone: 'success', label: 'Reply' },
  cancelled: { tone: 'neutral', label: 'Cancelled' },
  failed: { tone: 'danger', label: 'Failed' },
};

const DELIVERY_LABELS: Readonly<Record<string, string>> = {
  gmail_draft: 'Gmail draft',
  app_send: 'Sent by the app',
};

export function messageStatusLook(status: string): MessageStatusLook {
  return STATUS_LOOKS[status] ?? { tone: 'neutral', label: status };
}

export function deliveryLabel(delivery: string | null | undefined): string | null {
  return delivery ? (DELIVERY_LABELS[delivery] ?? delivery) : null;
}

export function formatWhen(value: string | null | undefined, locale?: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

const GENERIC_FAILURE = new CrmError('unknown', 'job', '').userMessage;

export function failureText(lastError: string | null | undefined): string | null {
  if (!lastError) return null;
  const code = lastError.split(':')[0]?.trim() ?? '';
  const known = new CrmError('unknown', 'job', code).userMessage;
  return known === GENERIC_FAILURE ? lastError : known;
}
