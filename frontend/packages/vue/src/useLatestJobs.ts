import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import type { Filter } from '@crm/core';
import { useView, type ViewOptions } from './useView';

export const LATEST_JOB_COLUMNS = ['id', 'status', 'last_error', 'company_id', 'created_at', 'updated_at'] as const;

export interface LatestJobsOptions extends ViewOptions {
  readonly limit?: number;
}

export function useLatestJobs(match: MaybeRefOrGetter<readonly Filter<'jobs'>[]>, options: LatestJobsOptions = {}) {
  const jobs = useView(
    'jobs',
    () => ({
      columns: LATEST_JOB_COLUMNS,
      filters: toValue(match),
      order: [{ column: 'created_at', ascending: false }],
      page: { index: 0, size: options.limit ?? 1 },
      count: null,
    }),
    options.enabled === undefined ? {} : { enabled: options.enabled },
  );
  return { ...jobs, latest: computed(() => jobs.rows.value[0] ?? null) };
}
