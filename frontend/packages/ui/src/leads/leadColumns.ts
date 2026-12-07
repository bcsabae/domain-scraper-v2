import { asObject, type Json } from '@crm/core';
import { parseSort, type BoardColumn, type BoardRow, type FieldDefinition } from '@crm/vue';

export type LeadCellKind = 'text' | 'contact' | 'stage' | 'move' | 'crawl' | 'enrichments' | 'datetime' | 'field' | 'custom';

export type TextColumn = 'company_name' | 'domain' | 'outcome_reason';
export type DateTimeColumn = 'next_action_at' | 'updated_at' | 'created_at';

interface ColumnBase {
  readonly id: string;
  readonly label: string;
  readonly sort?: BoardColumn;
}

export type LeadColumn =
  | (ColumnBase & { readonly kind: 'text'; readonly source: TextColumn })
  | (ColumnBase & { readonly kind: 'datetime'; readonly source: DateTimeColumn })
  | (ColumnBase & { readonly kind: 'contact' | 'stage' | 'move' | 'crawl' | 'enrichments' | 'custom' })
  | (ColumnBase & { readonly kind: 'field'; readonly source: 'company_attributes' | 'attributes'; readonly definition: FieldDefinition });

export interface CustomColumn {
  readonly id: string;
  readonly label: string;
}

export const BUILT_IN_LEAD_COLUMNS: readonly LeadColumn[] = [
  { id: 'company_name', label: 'Company', kind: 'text', source: 'company_name', sort: 'company_name' },
  { id: 'domain', label: 'Domain', kind: 'text', source: 'domain', sort: 'domain' },
  { id: 'contact', label: 'Contact', kind: 'contact', sort: 'contact_name' },
  { id: 'stage', label: 'Stage', kind: 'stage', sort: 'stage_position' },
  { id: 'stage_move', label: 'Move stage', kind: 'move', sort: 'stage_position' },
  { id: 'crawl', label: 'Crawl', kind: 'crawl', sort: 'crawl_status' },
  { id: 'enrichments', label: 'Enrichments', kind: 'enrichments' },
  { id: 'outcome_reason', label: 'Reason', kind: 'text', source: 'outcome_reason', sort: 'outcome_reason' },
  { id: 'next_action_at', label: 'Next action', kind: 'datetime', source: 'next_action_at', sort: 'next_action_at' },
  { id: 'updated_at', label: 'Updated', kind: 'datetime', source: 'updated_at', sort: 'updated_at' },
];

export const DEFAULT_LEAD_COLUMNS: readonly string[] = ['company_name', 'domain', 'stage', 'crawl', 'enrichments', 'outcome_reason'];

const FIELD_SOURCES = { company: 'company_attributes', enrollment: 'attributes' } as const;

export function fieldColumns(definitions: readonly FieldDefinition[], entity: keyof typeof FIELD_SOURCES): LeadColumn[] {
  return definitions.flatMap((definition) =>
    definition.key ? [{ id: `${entity}.${definition.key}`, label: definition.label, kind: 'field' as const, source: FIELD_SOURCES[entity], definition }] : [],
  );
}

export function customColumns(columns: readonly CustomColumn[]): LeadColumn[] {
  return columns.map((column) => ({ id: column.id, label: column.label, kind: 'custom' as const }));
}

export function pickColumns(ids: readonly string[], available: readonly LeadColumn[]): LeadColumn[] {
  const byId = new Map(available.map((column) => [column.id, column]));
  return ids.flatMap((id) => {
    const column = byId.get(id);
    return column ? [column] : [];
  });
}

export const INTERACTIVE_KINDS: ReadonlySet<LeadCellKind> = new Set(['move', 'crawl', 'enrichments']);

export function fieldValue(row: Pick<BoardRow, 'company_attributes' | 'attributes'>, column: Extract<LeadColumn, { kind: 'field' }>): Json | undefined {
  return asObject(row[column.source])[column.definition.key ?? ''];
}

export function describeSort(sort: string): string {
  return parseSort(sort)
    .map((order) => `${BUILT_IN_LEAD_COLUMNS.find((column) => column.sort === order.column)?.label ?? order.column} ${order.ascending === false ? '↓' : '↑'}`)
    .join(', ');
}
