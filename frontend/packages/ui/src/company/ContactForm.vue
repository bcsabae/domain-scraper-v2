<script setup lang="ts">
import { computed, ref } from 'vue';
import { useAction } from '@crm/vue';
import Button from '../primitives/Button.vue';
import Input from '../primitives/Input.vue';
import ActionError from '../parts/ActionError.vue';

export interface ContactFormValues {
  readonly full_name: string;
  readonly role: string;
  readonly email: string;
  readonly phone_e164: string;
}

const props = defineProps<{ companyId: string; contactId?: string | null; initial?: Partial<ContactFormValues> }>();
const emit = defineEmits<{ saved: [contactId: string]; cancel: [] }>();

const save = useAction('upsert_contact');
const values = ref<ContactFormValues>({ full_name: '', role: '', email: '', phone_e164: '', ...props.initial });
const filled = computed(() => [values.value.full_name, values.value.email, values.value.phone_e164].some((v) => v.trim() !== ''));

function payload() {
  const trimmed = Object.fromEntries(Object.entries(values.value).map(([key, value]) => [key, value.trim()]));
  const changed = Object.fromEntries(
    Object.entries(trimmed).filter(([key, value]) => (props.contactId ? value !== (props.initial?.[key as keyof ContactFormValues] ?? '') : value !== '')),
  );
  const withNulls = Object.fromEntries(Object.entries(changed).map(([key, value]) => [key, value === '' ? null : value]));
  return { company_id: props.companyId, ...(props.contactId ? { id: props.contactId } : {}), ...withNulls };
}

async function submit() {
  if (!filled.value) return;
  const id = await save.trigger({ p_values: payload() });
  if (id !== null) emit('saved', id);
}
</script>

<template>
  <form class="flex flex-col gap-2 rounded-md border border-border bg-surface p-3" @submit.prevent="submit">
    <div class="grid grid-cols-2 gap-2">
      <Input v-model="values.full_name" aria-label="Name" placeholder="Name" />
      <Input v-model="values.role" aria-label="Role" placeholder="Role" />
      <Input v-model="values.email" type="email" aria-label="Email" placeholder="Email" />
      <Input v-model="values.phone_e164" aria-label="Phone" placeholder="Phone, e.g. +441234567890" />
    </div>
    <ActionError :error="save.error.value" variant="block" class="text-xs" />
    <div class="flex justify-end gap-2">
      <Button size="sm" :disabled="save.pending.value" @click="emit('cancel')">Cancel</Button>
      <Button type="submit" size="sm" variant="primary" :disabled="!filled" :pending="save.pending.value">{{ contactId ? 'Save contact' : 'Add contact' }}</Button>
    </div>
  </form>
</template>
