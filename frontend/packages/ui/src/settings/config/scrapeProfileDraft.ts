import type { Json, ViewRow } from '@crm/core';

export interface ScrapeProfileDraft {
  name: string;
  is_default: boolean;
  config: Json;
  replaceSecrets: boolean;
  secret_refs: Json;
}

export function scrapeProfileToDraft(row: ViewRow<'scrape_profiles'> | null, isFirst = false): ScrapeProfileDraft {
  return { name: row?.name ?? '', is_default: row?.is_default ?? isFirst, config: row?.config ?? {}, replaceSecrets: false, secret_refs: {} };
}

export function scrapeProfileValues(draft: ScrapeProfileDraft, id: string | null, mayChangeSecrets: boolean): Record<string, Json> {
  return {
    ...(id ? { id } : {}),
    name: draft.name.trim(),
    is_default: draft.is_default,
    config: draft.config,
    ...(mayChangeSecrets && draft.replaceSecrets ? { secret_refs: draft.secret_refs } : {}),
  };
}
