<script setup lang="ts">
import { computed, ref } from 'vue';
import { nextWorkingMorning, parseScheduleInput, useAction } from '@crm/vue';
import Button from '../primitives/Button.vue';
import Input from '../primitives/Input.vue';
import ActionError from '../parts/ActionError.vue';
import FormField from '../parts/FormField.vue';
import { SCHEDULE_PROBLEMS } from './messageStatus';

const props = defineProps<{ messageId: string; now?: () => Date }>();
const emit = defineEmits<{ scheduled: [sendAt: string]; cancel: [] }>();

const currentTime = () => props.now?.() ?? new Date();
const timeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;

const schedule = useAction('schedule_message');
const when = ref(nextWorkingMorning(currentTime()));
const touched = ref(false);
const parsed = computed(() => parseScheduleInput(when.value, currentTime()));
const problem = computed(() => (touched.value && !parsed.value.ok ? SCHEDULE_PROBLEMS[parsed.value.problem] : null));

async function submit() {
  touched.value = true;
  const result = parseScheduleInput(when.value, currentTime());
  if (!result.ok) return;
  try {
    await schedule.run({ p_message_id: props.messageId, p_send_at: result.sendAt });
  } catch {
    return;
  }
  emit('scheduled', result.sendAt);
}
</script>

<template>
  <form class="flex flex-col gap-3" @submit.prevent="submit">
    <FormField label="Send at" :hint="`Your local time (${timeZone}).`" :error="problem">
      <Input v-model="when" type="datetime-local" :invalid="problem !== null" @blur="touched = true" @input="touched = true" />
    </FormField>
    <ActionError v-if="!problem" :error="schedule.error.value" variant="block" class="text-xs" />
    <div class="flex justify-end gap-2">
      <Button :disabled="schedule.pending.value" @click="emit('cancel')">Cancel</Button>
      <Button type="submit" variant="primary" :disabled="!parsed.ok" :pending="schedule.pending.value">Schedule</Button>
    </div>
  </form>
</template>
