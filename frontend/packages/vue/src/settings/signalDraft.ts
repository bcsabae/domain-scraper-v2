import { SIGNAL_KINDS, type Json, type SignalKind, type ViewRow } from '@crm/core';

export interface SignalDraft {
  name: string;
  field_key: string;
  label: string;
  kind: SignalKind;
  target: string;
  fails_run: boolean;
  enabled: boolean;
  value: Json;
}

const FIELD_KEY = /^[a-z][a-z0-9_]*$/;

export function signalToDraft(row: ViewRow<'signals'> | null): SignalDraft {
  return {
    name: row?.name ?? '',
    field_key: row?.field_key ?? '',
    label: '',
    kind: (SIGNAL_KINDS as readonly string[]).includes(row?.kind ?? '') ? (row?.kind as SignalKind) : 'contains',
    target: row?.target ?? 'text',
    fails_run: row?.fails_run ?? false,
    enabled: row?.enabled ?? true,
    value: row?.value ?? '',
  };
}

export type SignalProblem = 'name_required' | 'field_key_format';

export function signalErrors(draft: SignalDraft): Partial<Record<'name' | 'field_key', SignalProblem>> {
  return {
    ...(draft.name.trim() ? {} : { name: 'name_required' }),
    ...(FIELD_KEY.test(draft.field_key) ? {} : { field_key: 'field_key_format' }),
  };
}

export function signalValues(draft: SignalDraft, id: string | null): Record<string, Json> {
  return {
    ...(id ? { id } : {}),
    name: draft.name.trim(),
    field_key: draft.field_key,
    ...(draft.label.trim() ? { label: draft.label.trim() } : {}),
    kind: draft.kind,
    value: draft.value,
    target: draft.target,
    fails_run: draft.fails_run,
    enabled: draft.enabled,
  };
}
