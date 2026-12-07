import { invalidPlaceholders, type TemplateFamily, type TemplateVersion } from '@crm/vue';
import type { Json } from '@crm/core';

export interface TemplateDraft {
  key: string;
  subject: string;
  body: string;
  activate: boolean;
}

export type TemplateErrors = Partial<Record<'key' | 'subject' | 'body', string>>;

const TEMPLATE_KEY = /^[a-z0-9][a-z0-9_-]{0,62}$/;

export function templateToDraft(family: TemplateFamily | null): TemplateDraft {
  const version: TemplateVersion | null = family ? (family.active ?? family.versions[0] ?? null) : null;
  return { key: family?.key ?? '', subject: version?.subject ?? '', body: version?.body ?? '', activate: true };
}

export function validateTemplate(draft: TemplateDraft): TemplateErrors {
  const errors: TemplateErrors = {};
  if (!TEMPLATE_KEY.test(draft.key)) errors.key = 'Lowercase letters, digits, _ and -, starting with a letter or digit.';
  for (const part of ['subject', 'body'] as const) {
    const bad = invalidPlaceholders(draft[part]);
    if (!draft[part].trim()) errors[part] = part === 'subject' ? 'Write a subject.' : 'Write the text.';
    else if (bad.length) errors[part] = `Not a valid placeholder: ${bad.join(', ')}. Use lowercase names such as {{first_name}}.`;
  }
  return errors;
}

export function templateValues(draft: TemplateDraft): Record<string, Json> {
  return { key: draft.key, subject: draft.subject, body: draft.body, activate: draft.activate };
}
