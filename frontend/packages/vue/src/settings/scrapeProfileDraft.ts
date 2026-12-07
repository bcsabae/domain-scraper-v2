import { asObject, isJsonObject, SCRAPE_PROFILE_CODE_DEFAULTS, type Json, type ViewRow } from '@crm/core';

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

function mergeConfig(base: Json, override: Json): Json {
  if (!isJsonObject(base) || !isJsonObject(override)) return override;
  const merged: { [key: string]: Json | undefined } = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const current = merged[key];
    merged[key] = current !== undefined && value !== undefined ? mergeConfig(current, value) : value;
  }
  return merged;
}

export function scrapeProfileBase(profiles: readonly Pick<ViewRow<'scrape_profiles'>, 'id' | 'is_default' | 'config'>[], editingId: string | null): Json {
  const workspaceDefault = profiles.find((profile) => profile.is_default && profile.id !== editingId);
  return mergeConfig({ ...SCRAPE_PROFILE_CODE_DEFAULTS }, asObject(workspaceDefault?.config));
}
