import { computed, ref, toValue, type MaybeRefOrGetter } from 'vue';
import { useAction } from '../useAction';
import { useJob } from '../useJob';
import { useView } from '../useView';

export function useEnricherRun(enricherId: MaybeRefOrGetter<string | null | undefined>, companyId: MaybeRefOrGetter<string | null | undefined>) {
  const latest = useView(
    'jobs',
    () => ({
      columns: ['id', 'status', 'last_error', 'updated_at'] as const,
      filters: [
        { column: 'enricher_id', op: 'eq', value: toValue(enricherId) },
        { column: 'company_id', op: 'eq', value: toValue(companyId) },
      ],
      order: [{ column: 'created_at', ascending: false }],
      page: { index: 0, size: 1 },
      count: null,
    }),
    { enabled: () => !!toValue(enricherId) && !!toValue(companyId) },
  );
  const latestId = computed(() => latest.rows.value[0]?.id ?? null);
  const job = useJob(latestId);
  const queued = ref<number | null>(null);
  const action = useAction('run_enricher', {
    onSuccess: (count) => {
      queued.value = count;
      void latest.refetch();
    },
  });

  const run = async () => {
    const enricher = toValue(enricherId);
    const company = toValue(companyId);
    if (!enricher || !company) return 0;
    queued.value = null;
    return action.run({ p_enricher_id: enricher, p_company_ids: [company] });
  };

  return {
    run,
    pending: action.pending,
    error: action.error,
    allowed: action.allowed,
    queued: computed(() => queued.value),
    nothingQueued: computed(() => queued.value === 0),
    status: computed(() => job.status.value ?? latest.rows.value[0]?.status ?? null),
    lastError: computed(() => job.lastError.value ?? latest.rows.value[0]?.last_error ?? null),
    finished: job.finished,
  };
}
