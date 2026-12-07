import { toValue, type MaybeRefOrGetter } from 'vue';
import type { ViewRow } from '@crm/core';
import { usePagedView } from '../useView';

export const TIMELINE_COLUMNS = ['id', 'type', 'payload', 'actor_kind', 'created_at', 'company_id', 'enrollment_id', 'deal_id'] as const;

export type TimelineRow = Pick<ViewRow<'timeline'>, (typeof TIMELINE_COLUMNS)[number]>;

export type TimelineSubject = 'company_id' | 'enrollment_id' | 'deal_id' | 'contact_id';

export function useTimeline(
  subject: MaybeRefOrGetter<TimelineSubject>,
  id: MaybeRefOrGetter<string | null | undefined>,
  options: { readonly pageSize?: MaybeRefOrGetter<number> } = {},
) {
  return usePagedView(
    'timeline',
    () => ({
      columns: TIMELINE_COLUMNS,
      filters: [{ column: toValue(subject), op: 'eq', value: toValue(id) }],
      order: [{ column: 'created_at', ascending: false }, { column: 'id', ascending: false }],
    }),
    { enabled: () => !!toValue(id), pageSize: options.pageSize ?? 50 },
  );
}
