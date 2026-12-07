import type { Query, QueryClient } from '@tanstack/vue-query';
import type { ViewName } from '@crm/core';
import { scopeKey } from './keys';

export interface RefreshMeta {
  readonly views: readonly ViewName[];
}

function watchesAny(query: Query, views: readonly ViewName[]): boolean {
  const watched = (query.meta as Partial<RefreshMeta> | undefined)?.views ?? [];
  return watched.some((view) => views.includes(view));
}

export async function refreshViews(queryClient: QueryClient, scope: string | null, views: readonly ViewName[] | 'all'): Promise<void> {
  const filters =
    views === 'all' ? { queryKey: scopeKey(scope) } : { queryKey: scopeKey(scope), predicate: (query: Query) => watchesAny(query, views) };
  await queryClient.cancelQueries(filters);
  await queryClient.invalidateQueries(filters);
}
