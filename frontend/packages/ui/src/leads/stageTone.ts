import type { BadgeTone } from '../primitives/Badge.vue';

const KIND_TONES: Readonly<Record<string, BadgeTone>> = { open: 'info', won: 'success', lost: 'danger' };

export function stageTone(kind: string): BadgeTone {
  return KIND_TONES[kind] ?? 'neutral';
}
