import type { ViewColumn, ViewName, ViewRow } from './api';
import { forWorkspace, type CrmClient } from './client';
import { withAuthRetry } from './authRetry';
import { CrmError, toCrmError } from './errors';

export type FilterOp = 'eq' | 'neq' | 'lt' | 'lte' | 'gt' | 'gte' | 'in' | 'not_in' | 'is' | 'ilike';

export type FilterColumn<V extends ViewName> = ViewColumn<V> | `${ViewColumn<V>}->>${string}`;

interface ColumnFilter<C extends string> {
  readonly column: C;
  readonly op: FilterOp;
  readonly value: unknown;
}

export type Filter<V extends ViewName> = ColumnFilter<FilterColumn<V>>;

export interface Order<V extends ViewName> {
  readonly column: ViewColumn<V>;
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
  readonly filters?: readonly Filter<V>[];
  readonly anyOf?: readonly Filter<V>[];
  readonly order?: readonly Order<V>[];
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
  not(column: string, operator: string, value: unknown): T;
  is(column: string, value: boolean | null): T;
  ilike(column: string, pattern: string): T;
  or(filters: string): T;
}

type AnyFilter = ColumnFilter<string>;

const PLAIN_LITERAL = /^[A-Za-z0-9_\-+@*%]+$/;

export function postgrestLiteral(value: unknown): string {
  const text = String(value);
  return PLAIN_LITERAL.test(text) ? text : `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function listOf(filter: AnyFilter): readonly unknown[] {
  if (!Array.isArray(filter.value)) throw new CrmError('invalid', 'client', 'filter_in_needs_list', filter.column);
  return filter.value;
}

function nullOrBoolean(filter: AnyFilter): boolean | null {
  if (filter.value !== null && typeof filter.value !== 'boolean') throw new CrmError('invalid', 'client', 'filter_is_needs_null_or_boolean', filter.column);
  return filter.value;
}

function text(filter: AnyFilter): string {
  if (typeof filter.value !== 'string') throw new CrmError('invalid', 'client', 'filter_ilike_needs_text', filter.column);
  return filter.value;
}

const literalList = (values: readonly unknown[]) => `(${values.map(postgrestLiteral).join(',')})`;

export function encodeCondition(filter: AnyFilter): string {
  switch (filter.op) {
    case 'in':
      return `${filter.column}.in.${literalList(listOf(filter))}`;
    case 'not_in':
      return `${filter.column}.not.in.${literalList(listOf(filter))}`;
    case 'is':
      return `${filter.column}.is.${String(nullOrBoolean(filter))}`;
    case 'ilike':
      return `${filter.column}.ilike.${postgrestLiteral(text(filter))}`;
    default:
      return `${filter.column}.${filter.op}.${postgrestLiteral(filter.value)}`;
  }
}

export function applyFilter<T extends FilterTarget<T>>(target: T, filter: AnyFilter): T {
  const { column, op } = filter;
  switch (op) {
    case 'in':
      return target.in(column, listOf(filter));
    case 'not_in':
      return target.not(column, 'in', literalList(listOf(filter)));
    case 'is':
      return target.is(column, nullOrBoolean(filter));
    case 'ilike':
      return target.ilike(column, text(filter));
    default:
      return target[op](column, filter.value);
  }
}

export function applyAnyOf<T extends FilterTarget<T>>(target: T, filters: readonly AnyFilter[]): T {
  return filters.length ? target.or(filters.map(encodeCondition).join(',')) : target;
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
  builder = applyAnyOf(builder as never, query.anyOf ?? []) as typeof builder;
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
