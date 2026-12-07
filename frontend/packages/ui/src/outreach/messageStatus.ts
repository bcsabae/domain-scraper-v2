import type { ApproveMode, MessageState, ScheduleProblem, SendChoice } from '@crm/vue';
import type { BadgeTone } from '../primitives/Badge.vue';
import { formatDateTime } from '../parts/format';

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

export type DirectChoice = Exclude<SendChoice, 'schedule'>;

export const CHOICE_LABELS: Readonly<Record<Exclude<SendChoice, 'approve'>, string>> = {
  gmail_draft: 'Create Gmail draft',
  send_now: 'Send now',
  schedule: 'Schedule…',
  unschedule: 'Unschedule',
  mark_sent: 'I sent it myself',
};

function approvedText(mode: ApproveMode, to: string | null): string {
  switch (mode.kind) {
    case 'draft':
      return choiceDoneText('gmail_draft', mode, to);
    case 'send_now':
      return choiceDoneText('send_now', mode, to);
    case 'send_later':
      return `Approved. It goes out${to ? ` to ${to}` : ''} in ${mode.delayMinutes} minutes.`;
    case 'no_campaign':
    case 'unknown':
      return 'Approved.';
  }
}

export function choiceDoneText(choice: DirectChoice, approve: ApproveMode, to: string | null): string {
  switch (choice) {
    case 'approve':
      return approvedText(approve, to);
    case 'gmail_draft':
      return to ? `Gmail draft created for ${to}.` : 'Gmail draft created.';
    case 'send_now':
      return to ? `Sending to ${to} now.` : 'Sending now.';
    case 'mark_sent':
      return to ? `Marked as sent to ${to}.` : 'Marked as sent.';
    case 'unschedule':
      return 'Unscheduled. The email stays approved.';
  }
}

export function scheduledText(sendAt: string): string {
  return `Scheduled for ${formatDateTime(sendAt) ?? sendAt}.`;
}

export function templateVersionLabel(template: { readonly key: string; readonly version: number }): string {
  return `${template.key} v${template.version}`;
}
