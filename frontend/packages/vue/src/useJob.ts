import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { useQuery } from '@tanstack/vue-query';
import { fetchJob, isJobFailed, isJobFinished, toCrmError, type CrmError } from '@crm/core';
import { viewQueryKey } from './keys';
import { useCrm } from './plugin';

export function useJob(id: MaybeRefOrGetter<string | null | undefined>, options: { readonly intervalMs?: number } = {}) {
  const crm = useCrm();
  const store = crm.useSessionStore();
  const scope = computed(() => store.scope);
  const query = useQuery({
    queryKey: computed(() => viewQueryKey(scope.value, 'jobs', { id: toValue(id) })),
    queryFn: () => fetchJob(crm.client, toValue(id) as string),
    enabled: computed(() => scope.value !== null && !!toValue(id)),
    refetchInterval: (q) => {
      const job = q.state.data;
      return job === null || (job && isJobFinished(job)) ? false : (options.intervalMs ?? 1500);
    },
  });
  const job = computed(() => (scope.value === null ? null : (query.data.value ?? null)));
  return {
    job,
    status: computed(() => job.value?.status ?? null),
    finished: computed(() => (job.value ? isJobFinished(job.value) : false)),
    failed: computed(() => (job.value ? isJobFailed(job.value) : false)),
    lastError: computed(() => job.value?.last_error ?? null),
    error: computed<CrmError | null>(() => (query.error.value ? toCrmError(query.error.value) : null)),
  };
}
