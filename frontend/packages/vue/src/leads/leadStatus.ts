import type { Json } from '@crm/core';
import type { BoardRow } from './board';

export interface JobState {
  readonly status: string | null;
  readonly error: string | null;
}

export interface EnrichmentState extends JobState {
  readonly enricherId: string;
  readonly name: string;
  readonly kind: string | null;
}

interface JobInfo {
  readonly status?: unknown;
  readonly last_error?: unknown;
  readonly updated_at?: unknown;
  readonly name?: unknown;
  readonly kind?: unknown;
}

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

function entries(value: Json | null): [string, JobInfo][] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  return Object.entries(value).flatMap(([key, info]) => (info && typeof info === 'object' && !Array.isArray(info) ? [[key, info as JobInfo]] : []));
}

const BUSY = new Set(['queued', 'running']);
const FAILED = new Set(['failed', 'dead']);

export function crawlState(row: Pick<BoardRow, 'crawl_status' | 'crawl_error' | 'crawl_finished_at' | 'latest_jobs'>): JobState {
  const job = new Map(entries(row.latest_jobs)).get('crawl');
  const status = text(job?.status);
  const jobIsNewer = !row.crawl_finished_at || (text(job?.updated_at) ?? '') > row.crawl_finished_at;
  if (status && (BUSY.has(status) || (FAILED.has(status) && jobIsNewer))) return { status, error: text(job?.last_error) };
  return { status: row.crawl_status, error: row.crawl_error };
}

export function enrichmentStates(row: Pick<BoardRow, 'latest_enrichments'>): EnrichmentState[] {
  return entries(row.latest_enrichments)
    .map(([enricherId, job]) => ({
      enricherId,
      name: text(job.name) ?? enricherId,
      kind: text(job.kind),
      status: text(job.status),
      error: text(job.last_error),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
