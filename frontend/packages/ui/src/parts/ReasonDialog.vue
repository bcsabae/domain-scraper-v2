<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Button from '../primitives/Button.vue';
import Dialog from '../primitives/Dialog.vue';
import Select from '../primitives/Select.vue';
import Textarea from '../primitives/Textarea.vue';

const OTHER = '__other';

const open = defineModel<boolean>('open', { default: false });
const props = defineProps<{ title: string; label?: string; required?: boolean; choices?: readonly string[]; submitLabel?: string; pending?: boolean }>();
const emit = defineEmits<{ submit: [reason: string | null] }>();

const text = ref('');
const choice = ref('');
watch(open, (isOpen) => {
  if (!isOpen) return;
  text.value = '';
  choice.value = '';
});

const options = computed(() => [...(props.choices ?? []).map((c) => ({ value: c, label: c })), { value: OTHER, label: 'Other…' }]);
const reason = computed(() => (choice.value && choice.value !== OTHER ? choice.value : text.value.trim()) || null);
const showText = computed(() => !props.choices?.length || choice.value === OTHER);
const canSubmit = computed(() => !props.required || reason.value !== null);
</script>

<template>
  <Dialog v-model:open="open" :title="title">
    <form class="flex flex-col gap-3" @submit.prevent="canSubmit && emit('submit', reason)">
      <label class="flex flex-col gap-1 text-sm">
        <span>{{ label ?? 'Reason' }}{{ required ? '' : ' (optional)' }}</span>
        <Select v-if="choices?.length" v-model="choice" :options="options" placeholder="Choose…" />
      </label>
      <Textarea v-if="showText" v-model="text" :aria-label="label ?? 'Reason'" />
      <slot />
      <div class="flex justify-end gap-2">
        <Button :disabled="pending" @click="open = false">Cancel</Button>
        <Button type="submit" variant="primary" :disabled="!canSubmit" :pending="pending">{{ submitLabel ?? 'Save' }}</Button>
      </div>
    </form>
  </Dialog>
</template>
