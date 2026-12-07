import type { QueryClient } from '@tanstack/vue-query';
import type { ViewName } from '@crm/core';
import { scopeKey, viewKey } from './keys';

async function refreshKey(queryClient: QueryClient, queryKey: readonly unknown[]): Promise<void> {
  await queryClient.cancelQueries({ queryKey });
  await queryClient.invalidateQueries({ queryKey });
}

export function refreshViews(queryClient: QueryClient, scope: string | null, views: readonly ViewName[] | 'all'): Promise<void> {
  if (views === 'all') return refreshKey(queryClient, scopeKey(scope));
  return Promise.all(views.map((view) => refreshKey(queryClient, viewKey(scope, view)))).then(() => undefined);
}
