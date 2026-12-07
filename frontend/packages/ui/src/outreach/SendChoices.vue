<script setup lang="ts">
import { computed, ref } from 'vue';
import type { CrmError } from '@crm/core';
import { approveMode, sendChoices, useAction, useRow, type MessageRow, type SendChoice } from '@crm/vue';
import Button from '../primitives/Button.vue';
import Dialog from '../primitives/Dialog.vue';
import ActionError from '../parts/ActionError.vue';
import ConfirmDialog from '../parts/ConfirmDialog.vue';
import { approveLabel } from './messageStatus';
import ScheduleForm from './ScheduleForm.vue';

type DirectChoice = Exclude<SendChoice, 'schedule'>;

const props = defineProps<{ message: Pick<MessageRow, 'id' | 'status' | 'direction' | 'to_email' | 'campaign_id'>; now?: () => Date }>();
const emit = defineEmits<{ done: [] }>();

const actions = {
  approve: useAction('approve_message'),
  gmail_draft: useAction('create_gmail_draft'),
  send_now: useAction('send_now'),
  unschedule: useAction('unschedule_message'),
  mark_sent: useAction('mark_sent'),
} as const satisfies Record<DirectChoice, unknown>;
const scheduleAllowed = useAction('schedule_message').allowed;

const campaign = useRow('campaigns', () => props.message.campaign_id);
const approve = computed(() => approveMode(campaign.row.value, props.message.campaign_id !== null));
const approveText = computed(() => approveLabel(approve.value));
const choices = computed(() => new Set(sendChoices(props.message)));
const busy = ref<SendChoice | null>(null);
const error = ref<CrmError | null>(null);
const confirming = ref<DirectChoice | null>(null);
const scheduleOpen = ref(false);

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

const LABELS: Readonly<Record<Exclude<DirectChoice, 'approve'>, string>> = {
  gmail_draft: 'Create Gmail draft',
  send_now: 'Send now',
  unschedule: 'Unschedule',
  mark_sent: 'I sent it myself',
};

const directChoices = computed(() =>
  (['approve', 'gmail_draft', 'send_now', 'unschedule', 'mark_sent'] as const).filter((c) => choices.value.has(c) && actions[c].allowed.value),
);
const label = (choice: DirectChoice) => (choice === 'approve' ? approveText.value : LABELS[choice]);

async function run(choice: DirectChoice) {
  if (busy.value) return;
  busy.value = choice;
  error.value = null;
  try {
    await actions[choice].run({ p_message_id: props.message.id });
    confirming.value = null;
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

const confirmOpen = computed({
  get: () => confirming.value !== null,
  set: (open: boolean) => {
    if (!open && !busy.value) confirming.value = null;
  },
});
const confirmSpec = computed(() => (confirming.value ? confirmSpecs.value[confirming.value] : undefined));

function scheduled() {
  scheduleOpen.value = false;
  emit('done');
}
</script>

<template>
  <div v-if="choices.size > 0" class="flex flex-col gap-1">
    <div class="flex flex-wrap items-start gap-2" aria-label="Send choices" role="group" :aria-busy="busy !== null || undefined">
      <Button
        v-for="choice in directChoices"
        :key="choice"
        size="sm"
        :variant="choice === 'approve' ? 'primary' : choice === 'mark_sent' ? 'ghost' : 'secondary'"
        :disabled="busy !== null && busy !== choice"
        :pending="busy === choice && !confirming"
        @click="start(choice)"
      >{{ label(choice) }}</Button>
      <Button v-if="choices.has('schedule') && scheduleAllowed" size="sm" :disabled="busy !== null" @click="scheduleOpen = true">Schedule…</Button>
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
      <ScheduleForm :message-id="message.id" :now="now" @scheduled="scheduled" @cancel="scheduleOpen = false" />
    </Dialog>
  </div>
</template>
