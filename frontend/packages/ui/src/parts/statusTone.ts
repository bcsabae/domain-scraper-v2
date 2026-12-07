import type { BadgeTone } from '../primitives/Badge.vue';

export interface StatusLook {
  readonly tone: BadgeTone;
  readonly label: string;
  readonly busy: boolean;
  readonly failed: boolean;
}

const LOOKS: Readonly<Record<string, StatusLook>> = {
  queued: { tone: 'info', label: 'Waiting', busy: true, failed: false },
  running: { tone: 'info', label: 'Running', busy: true, failed: false },
  done: { tone: 'success', label: 'Done', busy: false, failed: false },
  empty: { tone: 'warning', label: 'Empty', busy: false, failed: false },
  failed: { tone: 'danger', label: 'Failed', busy: false, failed: true },
  dead: { tone: 'danger', label: 'Gave up', busy: false, failed: true },
  cancelled: { tone: 'neutral', label: 'Cancelled', busy: false, failed: false },
};

export function statusLook(status: string | null | undefined): StatusLook {
  if (!status) return { tone: 'neutral', label: 'Not run', busy: false, failed: false };
  return LOOKS[status] ?? { tone: 'neutral', label: status, busy: false, failed: false };
}
