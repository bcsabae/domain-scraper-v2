<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useAction } from '@crm/vue';
import Button from '../primitives/Button.vue';
import Dialog from '../primitives/Dialog.vue';
import Textarea from '../primitives/Textarea.vue';

const open = defineModel<boolean>('open', { default: false });
const props = withDefaults(defineProps<{ dealId: string; dealName: string; lostReasons?: readonly string[] }>(), { lostReasons: () => [] });
const emit = defineEmits<{ closed: [won: boolean] }>();

const close = useAction('close_deal');
const outcome = ref<'won' | 'lost' | null>(null);
const reason = ref('');
watch(open, (isOpen) => {
  if (!isOpen) return;
  outcome.value = null;
  reason.value = '';
  close.reset();
});

const canSubmit = computed(() => outcome.value !== null);

async function submit() {
  if (!outcome.value) return;
  const won = outcome.value === 'won';
  try {
    await close.run({ p_deal_id: props.dealId, p_won: won, ...(reason.value.trim() ? { p_reason: reason.value.trim() } : {}) });
    open.value = false;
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
        <select v-if="outcome === 'lost' && lostReasons.length" v-model="reason" aria-label="Lost reason" class="h-9 rounded-md border border-border bg-surface px-2 text-sm">
          <option value="">Choose…</option>
          <option v-for="r in lostReasons" :key="r" :value="r">{{ r }}</option>
        </select>
        <Textarea v-else v-model="reason" aria-label="Reason" />
      </label>
      <p v-if="close.error.value" class="text-xs text-danger" role="alert">{{ close.error.value.userMessage }}</p>
      <div class="flex justify-end gap-2">
        <Button :disabled="close.pending.value" @click="open = false">Cancel</Button>
        <Button type="submit" variant="primary" :disabled="!canSubmit" :pending="close.pending.value">Close deal</Button>
      </div>
    </form>
  </Dialog>
</template>
