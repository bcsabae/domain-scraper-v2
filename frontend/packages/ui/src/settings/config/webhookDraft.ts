import type { Json, ViewRow } from '@crm/core';

export interface WebhookDraft {
  event: string;
  url: string;
  filter: Json;
  options: Json;
  secretRef: string;
  removeSecret: boolean;
}

export function webhookToDraft(row: ViewRow<'webhooks'> | null): WebhookDraft {
  return { event: row?.event ?? 'manual', url: row?.url ?? '', filter: row?.filter ?? {}, options: row?.options ?? {}, secretRef: '', removeSecret: false };
}

export function webhookUrlProblem(url: string): string | null {
  return /^https:\/\/[^\s/]+\.[^\s/]+/i.test(url.trim()) ? null : 'Use a public https:// address.';
}

function secretChange(draft: WebhookDraft): Record<string, Json> {
  if (draft.removeSecret) return { secret_ref: null };
  return draft.secretRef.trim() ? { secret_ref: draft.secretRef.trim() } : {};
}

export function webhookValues(draft: WebhookDraft, id: string | null, mayChangeSecret: boolean): Record<string, Json> {
  return {
    ...(id ? { id } : {}),
    event: draft.event,
    url: draft.url.trim(),
    filter: draft.filter,
    options: draft.options,
    ...(mayChangeSecret ? secretChange(draft) : {}),
  };
}
