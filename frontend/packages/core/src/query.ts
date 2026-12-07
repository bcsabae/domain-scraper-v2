import type { ViewColumn, ViewName, ViewRow } from './api';
import { forWorkspace, type CrmClient } from './client';
import { withAuthRetry } from './authRetry';
import { CrmError, toCrmError } from './errors';

export type FilterOp = 'eq' | 'neq' | 'lt' | 'lte' | 'gt' | 'gte' | 'in' | 'is' | 'ilike';

export interface Filter {
  readonly column: string;
  readonly op: FilterOp;
  readonly value: unknown;
}

export interface Order {
  readonly column: string;
  readonly ascending?: boolean;
  readonly nullsFirst?: boolean;
}

export interface Page {
  readonly index: number;
  readonly size: number;
}

export type CountMode = 'exact' | 'planned' | 'estimated';

export interface ViewQuery<V extends ViewName, C extends ViewColumn<V> = ViewColumn<V>> {
  readonly view: V;
  readonly columns?: readonly C[];
  readonly filters?: readonly Filter[];
  readonly or?: string;
  readonly order?: readonly Order[];
  readonly page?: Page;
  readonly count?: CountMode | null;
}

export interface ViewPage<Row> {
  readonly rows: Row[];
  readonly total: number | null;
}

export const MAX_PAGE_SIZE = 1000;

export function pageRange(page: Page): [number, number] {
  if (!Number.isInteger(page.index) || page.index < 0) throw new CrmError('invalid', 'client', 'invalid_page');
  if (!Number.isInteger(page.size) || page.size < 1 || page.size > MAX_PAGE_SIZE) {
    throw new CrmError('invalid', 'client', 'invalid_page_size');
  }
  const from = page.index * page.size;
  return [from, from + page.size - 1];
}

interface FilterTarget<T> {
  eq(column: string, value: unknown): T;
  neq(column: string, value: unknown): T;
  lt(column: string, value: unknown): T;
  lte(column: string, value: unknown): T;
  gt(column: string, value: unknown): T;
  gte(column: string, value: unknown): T;
  in(column: string, values: readonly unknown[]): T;
  is(column: string, value: boolean | null): T;
  ilike(column: string, pattern: string): T;
}

export function applyFilter<T extends FilterTarget<T>>(target: T, filter: Filter): T {
  const { column, op, value } = filter;
  switch (op) {
    case 'in':
      if (!Array.isArray(value)) throw new CrmError('invalid', 'client', 'filter_in_needs_list', column);
      return target.in(column, value);
    case 'is':
      if (value !== null && typeof value !== 'boolean') throw new CrmError('invalid', 'client', 'filter_is_needs_null_or_boolean', column);
      return target.is(column, value);
    case 'ilike':
      if (typeof value !== 'string') throw new CrmError('invalid', 'client', 'filter_ilike_needs_text', column);
      return target.ilike(column, value);
    default:
      return target[op](column, value);
  }
}

export function fetchView<V extends ViewName, C extends ViewColumn<V> = ViewColumn<V>>(
  client: CrmClient,
  query: ViewQuery<V, C>,
): Promise<ViewPage<Pick<ViewRow<V>, C>>> {
  return withAuthRetry(client, (workspaceId) => readView(client, query, workspaceId));
}

async function readView<V extends ViewName, C extends ViewColumn<V> = ViewColumn<V>>(
  client: CrmClient,
  query: ViewQuery<V, C>,
  workspaceId: string | null,
): Promise<ViewPage<Pick<ViewRow<V>, C>>> {
  const select = query.columns?.length ? query.columns.join(',') : '*';
  const countMode = query.count === undefined ? 'exact' : query.count;
  let builder = client.supabase.from(query.view).select(select, countMode ? { count: countMode } : {});
  for (const filter of query.filters ?? []) builder = applyFilter(builder as never, filter) as typeof builder;
  if (query.or) builder = builder.or(query.or);
  for (const order of query.order ?? []) {
    builder = builder.order(order.column, {
      ascending: order.ascending ?? true,
      ...(order.nullsFirst === undefined ? {} : { nullsFirst: order.nullsFirst }),
    });
  }
  if (query.page) builder = builder.range(...pageRange(query.page));
  const { data, error, count } = await forWorkspace(builder, workspaceId);
  if (error) throw toCrmError(error);
  return { rows: (data ?? []) as unknown as Pick<ViewRow<V>, C>[], total: count ?? null };
}

export type ViewWithId = { [V in ViewName]: 'id' extends ViewColumn<V> ? V : never }[ViewName];

export function fetchRow<V extends ViewWithId>(client: CrmClient, view: V, id: string): Promise<ViewRow<V> | null> {
  return withAuthRetry(client, (workspaceId) => readRow(client, view, id, workspaceId));
}

async function readRow<V extends ViewWithId>(client: CrmClient, view: V, id: string, workspaceId: string | null): Promise<ViewRow<V> | null> {
  type SingleBuilder = PromiseLike<{ data: unknown; error: unknown }> & { setHeader(name: string, value: string): SingleBuilder };
  const builder = client.supabase.from(view).select('*') as unknown as {
    eq(column: string, value: string): { maybeSingle(): SingleBuilder };
  };
  const { data, error } = await forWorkspace(builder.eq('id', id).maybeSingle(), workspaceId);
  if (error) throw toCrmError(error);
  return (data ?? null) as ViewRow<V> | null;
}
