<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { toCrmError, type CrmError } from '@crm/core';
import { useSession } from '@crm/vue';
import { ActionError, Button, FormField, Input } from '@crm/ui';
import AuthCard from './AuthCard.vue';

const session = useSession();
const email = ref('');
const password = ref('');
const pending = ref(false);
const error = ref<CrmError | null>(null);
const form = ref<HTMLFormElement | null>(null);
onMounted(() => form.value?.querySelector<HTMLInputElement>('input[type="email"]')?.focus());

async function submit() {
  pending.value = true;
  error.value = null;
  try {
    await session.signIn(email.value, password.value);
  } catch (e) {
    error.value = toCrmError(e);
  } finally {
    pending.value = false;
  }
}
</script>

<template>
  <AuthCard title="Sign in">
    <form ref="form" class="flex flex-col gap-4" @submit.prevent="submit">
      <FormField label="Email">
        <Input v-model="email" type="email" autocomplete="username" required />
      </FormField>
      <FormField label="Password">
        <Input v-model="password" type="password" autocomplete="current-password" required />
      </FormField>
      <ActionError :error="error" variant="block" />
      <Button type="submit" variant="primary" :pending="pending">Sign in</Button>
    </form>
  </AuthCard>
</template>
