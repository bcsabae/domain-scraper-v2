<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Button from '../primitives/Button.vue';
import Dialog from '../primitives/Dialog.vue';
import Select from '../primitives/Select.vue';
import Textarea from '../primitives/Textarea.vue';
import FormField from './FormField.vue';

const OTHER = '__other';
const OTHER_LABEL = 'Other reason';

const open = defineModel<boolean>('open', { default: false });
const props = defineProps<{
  title: string;
  description?: string | undefined;
  label?: string | undefined;
  required?: boolean | undefined;
  choices?: readonly string[] | undefined;
  submitLabel?: string | undefined;
  pending?: boolean;
}>();
const emit = defineEmits<{ submit: [reason: string | null] }>();

const text = ref('');
const choice = ref('');
watch(open, (isOpen) => {
  if (!isOpen) return;
  text.value = '';
  choice.value = '';
});

const reasonLabel = computed(() => props.label ?? 'Reason');
const hasChoices = computed(() => !!props.choices?.length);
const options = computed(() => [...(props.choices ?? []).map((c) => ({ value: c, label: c })), { value: OTHER, label: 'Other…' }]);
const reason = computed(() => (choice.value && choice.value !== OTHER ? choice.value : text.value.trim()) || null);
const showText = computed(() => !hasChoices.value || choice.value === OTHER);
const textLabel = computed(() => (hasChoices.value ? OTHER_LABEL : reasonLabel.value));
const canSubmit = computed(() => !props.required || reason.value !== null);
</script>

<template>
  <Dialog v-model:open="open" :title="title" :description="description">
    <form class="flex flex-col gap-3" @submit.prevent="canSubmit && emit('submit', reason)">
      <FormField v-if="hasChoices" :label="reasonLabel" :optional="!required">
        <Select v-model="choice" :options="options" placeholder="Choose…" :aria-label="reasonLabel" />
      </FormField>
      <FormField v-if="showText" :label="textLabel" :optional="!required && !hasChoices">
        <Textarea v-model="text" :aria-label="textLabel" />
      </FormField>
      <slot />
      <div class="flex justify-end gap-2">
        <Button :disabled="pending" @click="open = false">Cancel</Button>
        <Button type="submit" variant="primary" :disabled="!canSubmit" :pending="pending">{{ submitLabel ?? 'Save' }}</Button>
      </div>
    </form>
  </Dialog>
</template>
