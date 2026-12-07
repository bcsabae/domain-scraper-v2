import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { fetchJob, isJobFailed, isJobFinished } from '@crm/core';
import { useCrmQuery } from './useCrmQuery';

export function useJob(id: MaybeRefOrGetter<string | null | undefined>, options: { readonly intervalMs?: number } = {}) {
  const query = useCrmQuery({
    key: () => ['view', 'jobs', { id: toValue(id) }],
    fn: ({ client }) => fetchJob(client, toValue(id) as string),
    invalidatedBy: ['jobs'],
    enabled: () => !!toValue(id),
    refetchInterval: (job) => (job === null || (job && isJobFinished(job)) ? false : (options.intervalMs ?? 1500)),
  });
  const job = computed(() => query.data.value ?? null);
  return {
    job,
    status: computed(() => job.value?.status ?? null),
    finished: computed(() => (job.value ? isJobFinished(job.value) : false)),
    failed: computed(() => (job.value ? isJobFailed(job.value) : false)),
    lastError: computed(() => job.value?.last_error ?? null),
    error: query.error,
  };
}
