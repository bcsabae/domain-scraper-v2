import type { Json } from '@crm/core';
import { invalidPlaceholders } from './placeholders';
import type { TemplateFamily, TemplateVersion } from './settingsViews';

export interface TemplateDraft {
  key: string;
  subject: string;
  body: string;
  activate: boolean;
}

export type TemplateProblem =
  | { readonly code: 'key_format' }
  | { readonly code: 'text_required' }
  | { readonly code: 'invalid_placeholders'; readonly placeholders: readonly string[] };

export type TemplateErrors = Partial<Record<'key' | 'subject' | 'body', TemplateProblem>>;

const TEMPLATE_KEY = /^[a-z0-9][a-z0-9_-]{0,62}$/;

export function templateToDraft(family: TemplateFamily | null): TemplateDraft {
  const version: TemplateVersion | null = family ? (family.active ?? family.versions[0] ?? null) : null;
  return { key: family?.key ?? '', subject: version?.subject ?? '', body: version?.body ?? '', activate: true };
}

export function validateTemplate(draft: TemplateDraft): TemplateErrors {
  const errors: TemplateErrors = {};
  if (!TEMPLATE_KEY.test(draft.key)) errors.key = { code: 'key_format' };
  for (const part of ['subject', 'body'] as const) {
    const bad = invalidPlaceholders(draft[part]);
    if (!draft[part].trim()) errors[part] = { code: 'text_required' };
    else if (bad.length) errors[part] = { code: 'invalid_placeholders', placeholders: bad };
  }
  return errors;
}

export function templateValues(draft: TemplateDraft): Record<string, Json> {
  return { key: draft.key, subject: draft.subject, body: draft.body, activate: draft.activate };
}
