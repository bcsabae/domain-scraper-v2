import type { QueryClient } from '@tanstack/vue-query';
import type { ViewName } from '@crm/core';
import { scopeKey, viewKey } from './keys';

export function refreshViews(queryClient: QueryClient, scope: string | null, views: readonly ViewName[] | 'all'): Promise<void> {
  if (views === 'all') return queryClient.invalidateQueries({ queryKey: scopeKey(scope) });
  return Promise.all(views.map((view) => queryClient.invalidateQueries({ queryKey: viewKey(scope, view) }))).then(() => undefined);
}
