import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import type { ViewRow } from '@crm/core';
import { useView } from '../useView';

export const FACT_COLUMNS = ['id', 'field_key', 'value', 'source', 'source_url', 'observed_at', 'priority'] as const;

export type FactRow = Pick<ViewRow<'facts'>, (typeof FACT_COLUMNS)[number]>;

function newerFirst(a: FactRow, b: FactRow): number {
  return b.priority - a.priority || Date.parse(b.observed_at) - Date.parse(a.observed_at);
}

export function factsByField(facts: readonly FactRow[]): Map<string, FactRow[]> {
  const grouped = new Map<string, FactRow[]>();
  for (const fact of facts) {
    if (!fact.field_key) continue;
    grouped.set(fact.field_key, [...(grouped.get(fact.field_key) ?? []), fact]);
  }
  for (const list of grouped.values()) list.sort(newerFirst);
  return grouped;
}

export function useFacts(subjectId: MaybeRefOrGetter<string | null | undefined>) {
  const result = useView(
    'facts',
    () => ({
      columns: FACT_COLUMNS,
      filters: [
        { column: 'subject_id', op: 'eq', value: toValue(subjectId) },
        { column: 'retracted_at', op: 'is', value: null },
      ],
      order: [{ column: 'field_key' }, { column: 'priority', ascending: false }, { column: 'observed_at', ascending: false }],
      count: null,
    }),
    { enabled: () => !!toValue(subjectId) },
  );
  const byField = computed(() => factsByField(result.rows.value));
  return { ...result, byField };
}
