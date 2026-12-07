<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useAction, useNotices } from '@crm/vue';
import Button from '../primitives/Button.vue';
import Dialog from '../primitives/Dialog.vue';
import Select from '../primitives/Select.vue';
import Textarea from '../primitives/Textarea.vue';
import ActionError from '../parts/ActionError.vue';

const open = defineModel<boolean>('open', { default: false });
const props = withDefaults(defineProps<{ dealId: string; dealName: string; lostReasons?: readonly string[] }>(), { lostReasons: () => [] });
const emit = defineEmits<{ closed: [won: boolean] }>();

const close = useAction('close_deal');
const notices = useNotices();
const outcome = ref<'won' | 'lost' | null>(null);
const reason = ref('');
watch(open, (isOpen) => {
  if (!isOpen) return;
  outcome.value = null;
  reason.value = '';
  close.reset();
});

const canSubmit = computed(() => outcome.value !== null);
const reasonOptions = computed(() => props.lostReasons.map((r) => ({ value: r, label: r })));

async function submit() {
  if (!outcome.value) return;
  const won = outcome.value === 'won';
  try {
    await close.run({ p_deal_id: props.dealId, p_won: won, ...(reason.value.trim() ? { p_reason: reason.value.trim() } : {}) });
    open.value = false;
    notices.show({ text: `${props.dealName} closed as ${won ? 'won' : 'lost'}.` });
    emit('closed', won);
  } catch {
    return;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="`Close ${dealName}`">
    <form class="flex flex-col gap-3" @submit.prevent="submit">
      <fieldset class="flex gap-4 text-sm">
        <legend class="mb-1 text-sm">Outcome</legend>
        <label class="flex items-center gap-1.5"><input v-model="outcome" type="radio" name="outcome" value="won" /> Won</label>
        <label class="flex items-center gap-1.5"><input v-model="outcome" type="radio" name="outcome" value="lost" /> Lost</label>
      </fieldset>
      <label class="flex flex-col gap-1 text-sm">
        <span>Reason (optional)</span>
        <Select v-if="outcome === 'lost' && lostReasons.length" v-model="reason" :options="reasonOptions" placeholder="Choose…" aria-label="Lost reason" />
        <Textarea v-else v-model="reason" aria-label="Reason" />
      </label>
      <ActionError :error="close.error.value" variant="block" class="text-xs" />
      <div class="flex justify-end gap-2">
        <Button :disabled="close.pending.value" @click="open = false">Cancel</Button>
        <Button type="submit" variant="primary" :disabled="!canSubmit" :pending="close.pending.value">Close deal</Button>
      </div>
    </form>
  </Dialog>
</template>
