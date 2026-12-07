import type { Json, ViewRow } from '@crm/core';

export interface EnricherDraft {
  kind: string;
  name: string;
  trigger: string;
  refresh_after: string;
  enabled: boolean;
  config: Json;
  condition: Json;
  writes: Json;
}

export function enricherToDraft(row: ViewRow<'enrichers'> | null): EnricherDraft {
  return {
    kind: row?.kind ?? 'ai_prompt',
    name: row?.name ?? '',
    trigger: row?.trigger ?? 'manual',
    refresh_after: row?.refresh_after ?? '',
    enabled: row?.enabled ?? true,
    config: row?.config ?? { provider: '' },
    condition: row?.condition ?? null,
    writes: row?.writes ?? [],
  };
}

export function enricherValues(draft: EnricherDraft, id: string | null): Record<string, Json> {
  return {
    ...(id ? { id } : { kind: draft.kind }),
    name: draft.name.trim(),
    trigger: draft.trigger,
    refresh_after: draft.refresh_after.trim() || null,
    enabled: draft.enabled,
    config: draft.config,
    condition: draft.condition,
    writes: draft.writes,
  };
}
