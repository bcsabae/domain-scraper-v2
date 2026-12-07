import { computed, ref, toValue, watch, type MaybeRefOrGetter } from 'vue';
import {
  MAX_PAGE_SIZE,
  fetchRow,
  fetchView,
  type Filter,
  type Order,
  type ViewColumn,
  type ViewName,
  type ViewQuery,
  type ViewRow,
  type ViewWithId,
} from '@crm/core';
import { useCrmQuery } from './useCrmQuery';

export type ViewSpec<V extends ViewName, C extends ViewColumn<V> = ViewColumn<V>> = Omit<ViewQuery<V, C>, 'view'>;

export interface ViewOptions {
  readonly enabled?: MaybeRefOrGetter<boolean>;
}

interface KeepOptions {
  readonly keepWhilePaging?: boolean;
}

const SPEC_POSITION = 4;

function sameList(spec: unknown): string {
  if (typeof spec !== 'object' || spec === null) return JSON.stringify(spec);
  const { page: _page, order: _order, ...rest } = spec as Record<string, unknown>;
  return JSON.stringify(rest);
}

function sameListAndScope(previous: readonly unknown[], next: readonly unknown[]): boolean {
  return previous[1] === next[1] && sameList(previous[SPEC_POSITION]) === sameList(next[SPEC_POSITION]);
}

export function useView<V extends ViewName, C extends ViewColumn<V> = ViewColumn<V>>(
  view: V,
  spec: MaybeRefOrGetter<ViewSpec<V, C>> = {},
  options: ViewOptions & KeepOptions = {},
) {
  const query = useCrmQuery({
    key: () => ['view', view, toValue(spec)],
    fn: ({ client }) => fetchView<V, C>(client, { ...toValue(spec), view }),
    invalidatedBy: [view],
    ...(options.enabled === undefined ? {} : { enabled: options.enabled }),
    ...(options.keepWhilePaging ? { keepPrevious: sameListAndScope } : {}),
  });
  return {
    rows: computed(() => query.data.value?.rows ?? []),
    total: computed(() => query.data.value?.total ?? null),
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  };
}

export type CappedSpec<V extends ViewName, C extends ViewColumn<V> = ViewColumn<V>> = Omit<ViewSpec<V, C>, 'page' | 'count'>;

export function useCappedView<V extends ViewName, C extends ViewColumn<V> = ViewColumn<V>>(
  view: V,
  spec: MaybeRefOrGetter<CappedSpec<V, C>> = {},
  options: ViewOptions = {},
) {
  const result = useView<V, C>(view, () => ({ ...toValue(spec), page: { index: 0, size: MAX_PAGE_SIZE }, count: 'exact' }), options);
  return {
    ...result,
    truncated: computed(() => result.total.value !== null && result.total.value > result.rows.value.length),
  };
}

export interface PagedSpec<V extends ViewName, C extends ViewColumn<V> = ViewColumn<V>> {
  readonly columns?: readonly C[];
  readonly filters?: readonly Filter<V>[];
  readonly anyOf?: readonly Filter<V>[];
  readonly order?: readonly Order<V>[];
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
  const query = useCrmQuery({
    key: () => ['view', view, { id: toValue(id) }],
    fn: ({ client }) => fetchRow(client, view, toValue(id) as string),
    invalidatedBy: [view],
    enabled: () => !!toValue(id) && (toValue(options.enabled) ?? true),
  });
  return {
    row: computed<ViewRow<V> | null>(() => query.data.value ?? null),
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  };
}
