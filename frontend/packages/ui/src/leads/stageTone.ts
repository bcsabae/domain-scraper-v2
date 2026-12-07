import type { BadgeTone } from '../primitives/Badge.vue';

export function stageTone(kind: string, automatic: boolean): BadgeTone {
  if (kind === 'won') return 'success';
  if (kind === 'lost') return automatic ? 'neutral' : 'danger';
  return automatic ? 'info' : 'warning';
}
