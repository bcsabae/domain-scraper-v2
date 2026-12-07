import type { SessionState } from '@crm/core';

export const CRM_ROOT = 'crm';

export function cacheScope(state: SessionState): string | null {
  if (state.status !== 'ready' || !state.user || !state.workspace) return null;
  return `${state.user.id}/${state.workspace.id}`;
}

export function scopeKey(scope: string | null): readonly unknown[] {
  return [CRM_ROOT, scope];
}

export function scopedKey(scope: string | null, key: readonly unknown[]): readonly unknown[] {
  return [CRM_ROOT, scope, ...key];
}
