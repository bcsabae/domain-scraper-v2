<script setup lang="ts">
import { computed, ref } from 'vue';
import type { CrmError } from '@crm/core';
import { approveMode, sendChoices, useAction, useNotices, useRow, type MessageRow, type SendChoice } from '@crm/vue';
import Button from '../primitives/Button.vue';
import Dialog from '../primitives/Dialog.vue';
import ActionError from '../parts/ActionError.vue';
import ConfirmDialog from '../parts/ConfirmDialog.vue';
import { approveLabel, CHOICE_LABELS, choiceDoneText, scheduledText, type DirectChoice } from './messageStatus';
import MoreMenu from './MoreMenu.vue';
import { reversal } from './reversal';
import ScheduleForm from './ScheduleForm.vue';

type MenuChoice = 'gmail_draft' | 'mark_sent' | 'schedule' | 'unschedule';

const MENU_CHOICES: readonly MenuChoice[] = ['gmail_draft', 'mark_sent', 'schedule', 'unschedule'];

interface Target {
  readonly id: string;
  readonly to: string | null;
  readonly previousSendAt: string | null;
}

const props = defineProps<{ message: Pick<MessageRow, 'id' | 'status' | 'direction' | 'to_email' | 'campaign_id' | 'scheduled_at'>; now?: () => Date }>();
const emit = defineEmits<{ done: [] }>();

const actions = {
  approve: useAction('approve_message'),
  gmail_draft: useAction('create_gmail_draft'),
  send_now: useAction('send_now'),
  unschedule: useAction('unschedule_message'),
  mark_sent: useAction('mark_sent'),
} as const satisfies Record<DirectChoice, unknown>;
const schedule = useAction('schedule_message');
const notices = useNotices();

const campaign = useRow('campaigns', () => props.message.campaign_id);
const approve = computed(() => approveMode(campaign.row.value, props.message.campaign_id !== null));
const approveText = computed(() => approveLabel(approve.value));
const choices = computed(() => new Set(sendChoices(props.message)));
const busy = ref<SendChoice | null>(null);
const error = ref<CrmError | null>(null);
const confirming = ref<DirectChoice | null>(null);
const scheduleOpen = ref(false);
const scheduleTarget = ref<Target | null>(null);

const offered = (choice: SendChoice) => choices.value.has(choice) && (choice === 'schedule' ? schedule.allowed.value : actions[choice].allowed.value);
const showApprove = computed(() => offered('approve'));
const showSendNow = computed(() => offered('send_now'));
const sameAsApprove = (key: MenuChoice) => key === 'gmail_draft' && showApprove.value && approve.value.kind === 'draft';
const menuItems = computed(() => MENU_CHOICES.filter((key) => offered(key) && !sameAsApprove(key)).map((key) => ({ key, label: CHOICE_LABELS[key] })));
const menuBusy = computed(() => busy.value !== null && (MENU_CHOICES as readonly string[]).includes(busy.value));
const hasChoices = computed(() => showApprove.value || showSendNow.value || menuItems.value.length > 0);

const recipient = computed(() => (props.message.to_email ? ` to ${props.message.to_email}` : ''));
const confirmSpecs = computed<Partial<Record<DirectChoice, { title: string; text: string; label: string }>>>(() => ({
  send_now: { title: 'Send this email now?', text: `It goes out${recipient.value} right away.`, label: 'Send now' },
  mark_sent: { title: 'Mark as sent by you?', text: 'Use this when you sent the email yourself, outside the app.', label: 'Mark as sent' },
  ...(approve.value.sends
    ? {
        approve: {
          title: approve.value.kind === 'unknown' ? 'Approve this email?' : 'Approve and send?',
          text: approve.value.kind === 'unknown'
            ? `Depending on the campaign's send mode, approving may send it${recipient.value} right away.`
            : approve.value.delayMinutes
              ? `It goes out${recipient.value} in ${approve.value.delayMinutes} minutes. You can unschedule it until then.`
              : `It goes out${recipient.value} right away.`,
          label: approveText.value,
        },
      }
    : {}),
}));

function currentTarget(): Target {
  const m = props.message;
  const sendAt = m.status === 'scheduled' ? m.scheduled_at : null;
  const future = sendAt !== null && new Date(sendAt).getTime() > (props.now?.() ?? new Date()).getTime();
  return { id: m.id, to: m.to_email, previousSendAt: future ? sendAt : null };
}

function rescheduleTo(target: Target, sendAt: string) {
  return reversal(notices, 'Undo', () => schedule.run({ p_message_id: target.id, p_send_at: sendAt }), scheduledText(sendAt));
}

function unscheduleAgain(target: Target) {
  return reversal(notices, 'Unschedule', () => actions.unschedule.run({ p_message_id: target.id }), choiceDoneText('unschedule', approve.value, target.to));
}

function undoOf(choice: DirectChoice, target: Target) {
  if (choice === 'unschedule' && target.previousSendAt) return rescheduleTo(target, target.previousSendAt);
  if (choice === 'approve' && approve.value.kind === 'send_later') return unscheduleAgain(target);
  return undefined;
}

async function run(choice: DirectChoice) {
  if (busy.value) return;
  const target = currentTarget();
  const doneText = choiceDoneText(choice, approve.value, target.to);
  const undo = undoOf(choice, target);
  busy.value = choice;
  error.value = null;
  try {
    await actions[choice].run({ p_message_id: target.id });
    confirming.value = null;
    notices.show({ text: doneText, ...(undo ? { action: undo } : {}) });
    emit('done');
  } catch (caught) {
    error.value = caught as CrmError;
  } finally {
    busy.value = null;
  }
}

function start(choice: DirectChoice) {
  if (busy.value) return;
  error.value = null;
  if (confirmSpecs.value[choice]) confirming.value = choice;
  else void run(choice);
}

function choose(choice: MenuChoice) {
  if (choice !== 'schedule') return start(choice);
  if (busy.value) return;
  error.value = null;
  scheduleTarget.value = currentTarget();
  scheduleOpen.value = true;
}

const confirmOpen = computed({
  get: () => confirming.value !== null,
  set: (open: boolean) => {
    if (!open && !busy.value) confirming.value = null;
  },
});
const confirmSpec = computed(() => (confirming.value ? confirmSpecs.value[confirming.value] : undefined));

function scheduled(sendAt: string) {
  scheduleOpen.value = false;
  const target = scheduleTarget.value ?? currentTarget();
  notices.show({ text: scheduledText(sendAt), action: target.previousSendAt ? rescheduleTo(target, target.previousSendAt) : unscheduleAgain(target) });
  emit('done');
}
</script>

<template>
  <div v-if="hasChoices" class="flex flex-col gap-1">
    <div class="flex flex-wrap items-center gap-2" aria-label="Send choices" role="group" :aria-busy="busy !== null || undefined">
      <Button
        v-if="showApprove"
        size="sm"
        variant="primary"
        :disabled="busy !== null && busy !== 'approve'"
        :pending="busy === 'approve' && !confirming"
        @click="start('approve')"
      >{{ approveText }}</Button>
      <MoreMenu v-if="menuItems.length" :items="menuItems" :disabled="busy !== null && !menuBusy" :pending="menuBusy && !confirming" @choose="choose" />
      <div v-if="showSendNow" class="ml-auto border-l border-border pl-3">
        <Button size="sm" :disabled="busy !== null && busy !== 'send_now'" :pending="busy === 'send_now' && !confirming" @click="start('send_now')">{{ CHOICE_LABELS.send_now }}</Button>
      </div>
    </div>
    <p v-if="choices.has('gmail_draft')" class="text-xs text-muted-foreground">
      To change the text once, create a Gmail draft, edit it in Gmail and send it there. The app records it as sent.
    </p>
    <ActionError v-if="!confirming" :error="error" variant="block" class="text-xs" />
    <ConfirmDialog
      v-if="confirmSpec"
      v-model:open="confirmOpen"
      :title="confirmSpec.title"
      :text="confirmSpec.text"
      :confirm-label="confirmSpec.label"
      :pending="busy !== null"
      @confirm="confirming && run(confirming)"
    >
      <ActionError :error="error" variant="block" />
    </ConfirmDialog>
    <Dialog v-model:open="scheduleOpen" title="Schedule this email">
      <ScheduleForm :message-id="scheduleTarget?.id ?? message.id" :now="now" @scheduled="scheduled" @cancel="scheduleOpen = false" />
    </Dialog>
  </div>
</template>
