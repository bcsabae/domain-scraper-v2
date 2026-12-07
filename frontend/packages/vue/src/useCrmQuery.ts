import { keepPreviousData, useQuery, type QueryKey } from '@tanstack/vue-query';
import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { toCrmError, withAuthRetry, type CrmClient, type CrmError, type ViewName } from '@crm/core';
import { scopedKey } from './keys';
import { useCrm } from './plugin';
import type { RefreshMeta } from './refresh';

export interface CrmQueryContext {
  readonly client: CrmClient;
  readonly workspaceId: string | null;
}

export interface CrmQueryOptions<T> {
  readonly key: MaybeRefOrGetter<readonly unknown[]>;
  readonly fn: (context: CrmQueryContext) => Promise<T>;
  readonly invalidatedBy: readonly ViewName[];
  readonly enabled?: MaybeRefOrGetter<boolean>;
  readonly staleTime?: number;
  readonly refetchInterval?: (data: T | undefined) => number | false;
  readonly keepPrevious?: (previousKey: readonly unknown[], nextKey: readonly unknown[]) => boolean;
}

export function useCrmQuery<T>(options: CrmQueryOptions<T>) {
  const crm = useCrm();
  const store = crm.useSessionStore();
  const scope = computed(() => store.scope);
  const queryKey = computed<QueryKey>(() => scopedKey(scope.value, toValue(options.key)));
  const meta: RefreshMeta = { views: options.invalidatedBy };
  const query = useQuery({
    queryKey,
    queryFn: () => withAuthRetry(crm.client, (workspaceId: string | null) => options.fn({ client: crm.client, workspaceId })),
    enabled: computed(() => scope.value !== null && (toValue(options.enabled) ?? true)),
    meta: meta as unknown as Record<string, unknown>,
    ...(options.staleTime === undefined ? {} : { staleTime: options.staleTime }),
    ...(options.refetchInterval ? { refetchInterval: (q: { state: { data: T | undefined } }) => options.refetchInterval?.(q.state.data) ?? false } : {}),
    placeholderData: (previous, previousQuery) =>
      previousQuery && options.keepPrevious?.(previousQuery.queryKey, queryKey.value) ? keepPreviousData(previous) : undefined,
  });
  return {
    data: computed<T | undefined>(() => (scope.value === null ? undefined : query.data.value)),
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: computed<CrmError | null>(() => (query.error.value ? toCrmError(query.error.value) : null)),
    refetch: query.refetch,
  };
}
