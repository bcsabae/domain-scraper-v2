import type { SessionState, ViewName } from '@crm/core';

export const CRM_ROOT = 'crm';

export function cacheScope(state: SessionState): string | null {
  if (state.status !== 'ready' || !state.user || !state.workspace) return null;
  return `${state.user.id}/${state.workspace.id}`;
}

export function scopeKey(scope: string | null): readonly unknown[] {
  return [CRM_ROOT, scope];
}

export function viewKey(scope: string | null, view: ViewName): readonly unknown[] {
  return [CRM_ROOT, scope, 'view', view];
}

export function viewQueryKey(scope: string | null, view: ViewName, spec: unknown): readonly unknown[] {
  return [...viewKey(scope, view), spec];
}
