import type { ViewRow } from './api';
import type { CrmClient } from './client';
import { CrmError } from './errors';
import { fetchRow } from './query';

export type Job = ViewRow<'jobs'>;
export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'dead' | 'cancelled';

const FINISHED: ReadonlySet<string> = new Set(['done', 'failed', 'dead', 'cancelled']);

export function isJobFinished(job: Pick<Job, 'status'>): boolean {
  return FINISHED.has(job.status);
}

export function isJobFailed(job: Pick<Job, 'status'>): boolean {
  return job.status === 'failed' || job.status === 'dead';
}

export function fetchJob(client: CrmClient, id: string): Promise<Job | null> {
  return fetchRow(client, 'jobs', id);
}

export interface WaitOptions {
  readonly intervalMs?: number;
  readonly timeoutMs?: number;
}

export async function waitForJob(client: CrmClient, id: string, options: WaitOptions = {}): Promise<Job> {
  const interval = options.intervalMs ?? 1000;
  const deadline = Date.now() + (options.timeoutMs ?? 120000);
  for (;;) {
    const job = await fetchJob(client, id);
    if (!job) throw new CrmError('not_found', 'P0002', 'job_not_found', id);
    if (isJobFinished(job)) return job;
    if (Date.now() + interval > deadline) throw new CrmError('retry_later', 'client', 'job_wait_timeout', id);
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}
