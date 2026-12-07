<script setup lang="ts">
import { computed, ref } from 'vue';
import { sendChoices, useAction, type MessageRow } from '@crm/vue';
import Button from '../primitives/Button.vue';
import Dialog from '../primitives/Dialog.vue';
import ActionButton from '../parts/ActionButton.vue';
import ScheduleForm from './ScheduleForm.vue';

const props = defineProps<{ message: Pick<MessageRow, 'id' | 'status' | 'direction' | 'to_email'>; now?: () => Date }>();
const emit = defineEmits<{ done: [] }>();

const choices = computed(() => new Set(sendChoices(props.message)));
const args = computed(() => ({ p_message_id: props.message.id }));
const scheduleOpen = ref(false);
const scheduleAllowed = useAction('schedule_message').allowed;

function scheduled() {
  scheduleOpen.value = false;
  emit('done');
}
</script>

<template>
  <div v-if="choices.size > 0" class="flex flex-wrap items-start gap-2" aria-label="Send choices" role="group">
    <ActionButton v-if="choices.has('approve')" action="approve_message" :args="args" variant="primary" size="sm" @done="emit('done')">Approve</ActionButton>
    <ActionButton v-if="choices.has('gmail_draft')" action="create_gmail_draft" :args="args" size="sm" @done="emit('done')">Create Gmail draft</ActionButton>
    <ActionButton
      v-if="choices.has('send_now')"
      action="send_now"
      :args="args"
      size="sm"
      :confirm="{ title: 'Send this email now?', text: message.to_email ? `It goes to ${message.to_email}.` : undefined, confirmLabel: 'Send now' }"
      @done="emit('done')"
    >Send now</ActionButton>
    <Button v-if="choices.has('schedule') && scheduleAllowed" size="sm" @click="scheduleOpen = true">Schedule…</Button>
    <ActionButton v-if="choices.has('unschedule')" action="unschedule_message" :args="args" size="sm" @done="emit('done')">Unschedule</ActionButton>
    <ActionButton
      v-if="choices.has('mark_sent')"
      action="mark_sent"
      :args="args"
      size="sm"
      variant="ghost"
      :confirm="{ title: 'Mark as sent by you?', text: 'Use this when you sent the email yourself, outside the app.', confirmLabel: 'Mark as sent' }"
      @done="emit('done')"
    >I sent it myself</ActionButton>
    <Dialog v-model:open="scheduleOpen" title="Schedule this email">
      <ScheduleForm :message-id="message.id" :now="now" @scheduled="scheduled" @cancel="scheduleOpen = false" />
    </Dialog>
  </div>
</template>
