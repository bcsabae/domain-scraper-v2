import { VIEW_COLUMN_NAMES, type Filter, type Order, type ViewColumn, type ViewRow } from '@crm/core';

export type BoardRow = ViewRow<'campaign_board'>;
export type BoardColumn = ViewColumn<'campaign_board'>;

export const DEFAULT_BOARD_SORT = 'stage_position,company_name';

const BOARD_COLUMNS: ReadonlySet<string> = new Set(VIEW_COLUMN_NAMES.campaign_board);

export function isBoardColumn(column: string): column is BoardColumn {
  return BOARD_COLUMNS.has(column);
}

export type BoardOrder = Order<'campaign_board'>;
export type BoardFilter = Filter<'campaign_board'>;

export function parseSort(text: string | null | undefined): BoardOrder[] {
  return (text ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map((part) => {
      const descending = part.endsWith('.desc');
      const column = part.replace(/\.(asc|desc)$/, '');
      return { column, ascending: !descending };
    })
    .flatMap((order) => (isBoardColumn(order.column) ? [{ column: order.column, ascending: order.ascending }] : []));
}

export function formatSort(orders: readonly BoardOrder[]): string {
  return orders.map((order) => (order.ascending === false ? `${order.column}.desc` : order.column)).join(',');
}

const SECONDARY_SORT: BoardColumn = 'company_name';

export function toggleSort(current: string, column: BoardColumn): string {
  const [first] = parseSort(current);
  const ascending = first?.column === column ? first.ascending === false : true;
  return formatSort(column === SECONDARY_SORT ? [{ column, ascending }] : [{ column, ascending }, { column: SECONDARY_SORT }]);
}

export function boardOrder(sort: string | null | undefined): BoardOrder[] {
  const orders = parseSort(sort);
  const base = orders.length ? orders : parseSort(DEFAULT_BOARD_SORT);
  return base.some((order) => order.column === 'id') ? base : [...base, { column: 'id' }];
}

export function boardFilters(campaignId: string, stageKeys: readonly string[] | null, extra: readonly BoardFilter[] = []): BoardFilter[] {
  const filters: BoardFilter[] = [{ column: 'campaign_id', op: 'eq', value: campaignId }];
  if (stageKeys) filters.push({ column: 'stage_key', op: 'in', value: [...stageKeys] });
  return [...filters, ...extra];
}
