import { computed, ref, toValue, type MaybeRefOrGetter } from 'vue';
import { useAction } from '../useAction';
import { useJob } from '../useJob';
import { useLatestJobs } from '../useLatestJobs';

export function useEnricherRun(enricherId: MaybeRefOrGetter<string | null | undefined>, companyId: MaybeRefOrGetter<string | null | undefined>) {
  const latest = useLatestJobs(
    () => [
      { column: 'enricher_id', op: 'eq', value: toValue(enricherId) },
      { column: 'company_id', op: 'eq', value: toValue(companyId) },
    ],
    { enabled: () => !!toValue(enricherId) && !!toValue(companyId) },
  );
  const job = useJob(() => latest.latest.value?.id ?? null);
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
    trigger: () => run().catch(() => null),
    pending: action.pending,
    error: action.error,
    allowed: action.allowed,
    queued: computed(() => queued.value),
    nothingQueued: computed(() => queued.value === 0),
    status: computed(() => job.status.value ?? latest.latest.value?.status ?? null),
    lastError: computed(() => job.lastError.value ?? latest.latest.value?.last_error ?? null),
    finished: job.finished,
  };
}
