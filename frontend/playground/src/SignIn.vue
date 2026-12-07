<script setup lang="ts">
import { ref } from 'vue';
import { toCrmError, type CrmError } from '@crm/core';
import { useSession } from '@crm/vue';
import { Button, Input } from '@crm/ui';

const session = useSession();
const email = ref('');
const password = ref('');
const pending = ref(false);
const error = ref<CrmError | null>(null);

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
  <div class="flex min-h-screen items-center justify-center">
    <form class="flex w-80 flex-col gap-3 rounded-md border border-border bg-surface p-6" @submit.prevent="submit">
      <h1 class="text-lg font-semibold">Sign in</h1>
      <label class="flex flex-col gap-1 text-sm">Email<Input v-model="email" type="email" autocomplete="username" /></label>
      <label class="flex flex-col gap-1 text-sm">Password<Input v-model="password" type="password" autocomplete="current-password" /></label>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error.userMessage }}</p>
      <Button type="submit" variant="primary" :pending="pending">Sign in</Button>
    </form>
  </div>
</template>
