import type { ApproveMode, MessageState, ScheduleProblem } from '@crm/vue';
import type { BadgeTone } from '../primitives/Badge.vue';

export interface MessageStatusLook {
  readonly tone: BadgeTone;
  readonly label: string;
}

const STATUS_LOOKS: Readonly<Record<string, MessageStatusLook>> = {
  draft: { tone: 'neutral', label: 'Draft' },
  approved: { tone: 'info', label: 'Approved' },
  scheduled: { tone: 'info', label: 'Scheduled' },
  sent: { tone: 'success', label: 'Sent' },
  received: { tone: 'success', label: 'Reply' },
  cancelled: { tone: 'neutral', label: 'Cancelled' },
  failed: { tone: 'danger', label: 'Failed' },
};

const DELIVERY_LABELS: Readonly<Record<string, string>> = {
  gmail_draft: 'Gmail draft',
  app_send: 'Sent by the app',
};

export const MESSAGE_STATE_LABELS: Readonly<Record<MessageState, string>> = {
  drafts: 'Drafts',
  follow_ups: 'Follow-ups due',
  queued: 'Approved and scheduled',
  sent: 'Sent',
  replies: 'Replies',
  failed: 'Failed',
};

export const SCHEDULE_PROBLEMS: Readonly<Record<ScheduleProblem, string>> = {
  missing: 'Choose a date and time.',
  past: 'Choose a time in the future.',
};

export function messageStatusLook(status: string): MessageStatusLook {
  return STATUS_LOOKS[status] ?? { tone: 'neutral', label: status };
}

export function deliveryLabel(delivery: string | null | undefined): string | null {
  return delivery ? (DELIVERY_LABELS[delivery] ?? delivery) : null;
}

export function approveLabel(mode: ApproveMode): string {
  switch (mode.kind) {
    case 'draft':
      return 'Approve: Gmail draft';
    case 'send_now':
      return 'Approve: send now';
    case 'send_later':
      return `Approve: send in ${mode.delayMinutes} min`;
    case 'no_campaign':
    case 'unknown':
      return 'Approve';
  }
}
