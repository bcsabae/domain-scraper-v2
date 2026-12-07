import { keepPreviousData, useQuery } from '@tanstack/vue-query';
import { computed, ref, toValue, watch, type MaybeRefOrGetter, type Ref } from 'vue';
import {
  fetchRow,
  fetchView,
  toCrmError,
  type CrmError,
  type Filter,
  type Order,
  type ViewColumn,
  type ViewName,
  type ViewQuery,
  type ViewRow,
  type ViewWithId,
} from '@crm/core';
import { viewQueryKey } from './keys';
import { useCrm } from './plugin';

export type ViewSpec<V extends ViewName, C extends ViewColumn<V> = ViewColumn<V>> = Omit<ViewQuery<V, C>, 'view'>;

export interface ViewOptions {
  readonly enabled?: MaybeRefOrGetter<boolean>;
}

interface KeepOptions {
  readonly keepWhilePaging?: boolean;
}

function sameRows(spec: unknown): string {
  if (typeof spec !== 'object' || spec === null) return JSON.stringify(spec);
  const { page: _page, order: _order, ...rest } = spec as Record<string, unknown>;
  return JSON.stringify(rest);
}

function useScope() {
  const crm = useCrm();
  const store = crm.useSessionStore();
  const scope = computed(() => store.scope);
  return { crm, scope };
}

function asCrmError(error: Ref<unknown>) {
  return computed<CrmError | null>(() => (error.value ? toCrmError(error.value) : null));
}

export function useView<V extends ViewName, C extends ViewColumn<V> = ViewColumn<V>>(
  view: V,
  spec: MaybeRefOrGetter<ViewSpec<V, C>> = {},
  options: ViewOptions & KeepOptions = {},
) {
  const { crm, scope } = useScope();
  const query = useQuery({
    queryKey: computed(() => viewQueryKey(scope.value, view, toValue(spec))),
    queryFn: () => fetchView<V, C>(crm.client, { ...toValue(spec), view }),
    enabled: computed(() => scope.value !== null && (toValue(options.enabled) ?? true)),
    placeholderData: (previous, previousQuery) =>
      options.keepWhilePaging &&
      previousQuery?.queryKey[1] === scope.value &&
      sameRows(previousQuery.queryKey[4]) === sameRows(toValue(spec))
        ? keepPreviousData(previous)
        : undefined,
  });
  const page = computed(() => (scope.value === null ? undefined : query.data.value));
  return {
    rows: computed(() => page.value?.rows ?? []),
    total: computed(() => page.value?.total ?? null),
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: asCrmError(query.error),
    refetch: query.refetch,
  };
}

export interface PagedSpec<V extends ViewName, C extends ViewColumn<V> = ViewColumn<V>> {
  readonly columns?: readonly C[];
  readonly filters?: readonly Filter[];
  readonly or?: string;
  readonly order?: readonly Order[];
}

export function usePagedView<V extends ViewName, C extends ViewColumn<V> = ViewColumn<V>>(
  view: V,
  spec: MaybeRefOrGetter<PagedSpec<V, C>> = {},
  options: ViewOptions & { readonly pageSize?: MaybeRefOrGetter<number> } = {},
) {
  const pageIndex = ref(0);
  const pageSize = computed(() => toValue(options.pageSize) ?? 50);
  watch([() => JSON.stringify(toValue(spec)), pageSize], () => {
    pageIndex.value = 0;
  });
  const result = useView<V, C>(view, () => ({ ...toValue(spec), page: { index: pageIndex.value, size: pageSize.value } }), {
    ...options,
    keepWhilePaging: true,
  });
  const pageCount = computed(() => (result.total.value === null ? null : Math.max(1, Math.ceil(result.total.value / pageSize.value))));
  const hasNext = computed(() => pageCount.value === null || pageIndex.value + 1 < pageCount.value);
  watch(pageCount, (count) => {
    if (count !== null && pageIndex.value > count - 1) pageIndex.value = count - 1;
  });
  return {
    ...result,
    pageIndex,
    pageSize,
    pageCount,
    hasNext,
    hasPrevious: computed(() => pageIndex.value > 0),
    next: () => {
      if (hasNext.value) pageIndex.value += 1;
    },
    previous: () => {
      if (pageIndex.value > 0) pageIndex.value -= 1;
    },
    goTo: (index: number) => {
      pageIndex.value = Math.max(0, pageCount.value === null ? index : Math.min(index, pageCount.value - 1));
    },
  };
}

export function useRow<V extends ViewWithId>(view: V, id: MaybeRefOrGetter<string | null | undefined>, options: ViewOptions = {}) {
  const { crm, scope } = useScope();
  const query = useQuery({
    queryKey: computed(() => viewQueryKey(scope.value, view, { id: toValue(id) })),
    queryFn: () => fetchRow(crm.client, view, toValue(id) as string),
    enabled: computed(() => scope.value !== null && !!toValue(id) && (toValue(options.enabled) ?? true)),
  });
  return {
    row: computed<ViewRow<V> | null>(() => (scope.value === null ? null : (query.data.value ?? null))),
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: asCrmError(query.error),
    refetch: query.refetch,
  };
}
