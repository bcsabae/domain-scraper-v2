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

export function moveNotice(summary: MoveSummary, stageLabel: string): string {
  const moved = `Moved ${plural(summary.done, 'lead', 'leads')} to ${stageLabel}`;
  const parts = [summary.stoppedBy ? `${moved}, then stopped: ${summary.stoppedBy.userMessage}` : `${moved}.`];
  if (summary.skipped) parts.push(`${summary.skipped} already there.`);
  const first = summary.failed[0];
  if (first) parts.push(`${summary.failed.length} failed: ${first.error.userMessage}`);
  return parts.join(' ');
}

export function movedLeadNotice(leadName: string | null | undefined, stageLabel: string): string {
  return `Moved ${leadName || 'the lead'} to ${stageLabel}.`;
}

export function movedBackNotice(count: number, leadName?: string | null): string {
  return count === 1 && leadName ? `Moved ${leadName} back.` : `Moved ${plural(count, 'lead', 'leads')} back.`;
}

export function undoFailedNotice(count: number, message: string): string {
  return `Could not move ${plural(count, 'lead', 'leads')} back: ${message}`;
}

export function alreadyThereNotice(stageLabel: string): string {
  return `All selected leads are already in ${stageLabel}.`;
}

export function moveLeadsTitle(count: number, stageLabel: string): string {
  return `Move ${plural(count, 'lead', 'leads')} to ${stageLabel}?`;
}
