<script setup lang="ts">
import { computed, ref } from 'vue';
import { parseScheduleInput, useAction } from '@crm/vue';
import Button from '../primitives/Button.vue';
import Input from '../primitives/Input.vue';

const props = defineProps<{ messageId: string; now?: () => Date }>();
const emit = defineEmits<{ scheduled: [sendAt: string]; cancel: [] }>();

const schedule = useAction('schedule_message');
const when = ref('');
const touched = ref(false);
const parsed = computed(() => parseScheduleInput(when.value, props.now?.() ?? new Date()));
const problem = computed(() => (touched.value && !parsed.value.ok ? parsed.value.reason : null));

async function submit() {
  touched.value = true;
  const result = parsed.value;
  if (!result.ok) return;
  try {
    await schedule.run({ p_message_id: props.messageId, p_send_at: result.sendAt });
    emit('scheduled', result.sendAt);
  } catch {
    return;
  }
}
</script>

<template>
  <form class="flex flex-col gap-3" @submit.prevent="submit">
    <label class="flex flex-col gap-1 text-sm">
      <span>Send at</span>
      <Input v-model="when" type="datetime-local" :invalid="problem !== null" aria-label="Send at" @blur="touched = true" />
    </label>
    <p v-if="problem" class="text-xs text-danger" role="alert">{{ problem }}</p>
    <p v-else-if="schedule.error.value" class="text-xs text-danger" role="alert">{{ schedule.error.value.userMessage }}</p>
    <div class="flex justify-end gap-2">
      <Button :disabled="schedule.pending.value" @click="emit('cancel')">Cancel</Button>
      <Button type="submit" variant="primary" :pending="schedule.pending.value">Schedule</Button>
    </div>
  </form>
</template>
