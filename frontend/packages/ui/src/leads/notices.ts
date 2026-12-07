export const NOTHING_QUEUED = 'Nothing was queued: already queued, up to date, or its condition does not match.';

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function queuedNotice(count: number): string {
  return count === 0 ? NOTHING_QUEUED : `Queued ${plural(count, 'job', 'jobs')}.`;
}

export function retryNotice(count: number): string | null {
  return count === 0 ? NOTHING_QUEUED : null;
}

export interface MoveSummary {
  readonly done: number;
  readonly skipped: number;
  readonly failed: readonly { readonly error: { readonly userMessage: string } }[];
  readonly stoppedBy: { readonly userMessage: string } | null;
}

export function moveNotice(summary: MoveSummary): string {
  const moved = `Moved ${plural(summary.done, 'lead', 'leads')}`;
  const parts = [summary.stoppedBy ? `${moved}, then stopped: ${summary.stoppedBy.userMessage}` : `${moved}.`];
  if (summary.skipped) parts.push(`${summary.skipped} already there.`);
  const first = summary.failed[0];
  if (first) parts.push(`${summary.failed.length} failed: ${first.error.userMessage}`);
  return parts.join(' ');
}
