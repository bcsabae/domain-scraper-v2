<script setup lang="ts">
import type { CrmError } from '@crm/core';
import { CircleAlert, Inbox } from 'lucide-vue-next';
import Button from '../primitives/Button.vue';
import Spinner from '../primitives/Spinner.vue';

defineProps<{ loading?: boolean; error?: CrmError | null; empty?: boolean; emptyText?: string; loadingText?: string }>();
const emit = defineEmits<{ retry: [] }>();
</script>

<template>
  <div v-if="loading" class="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground" role="status">
    <Spinner class="size-4" />
    {{ loadingText ?? 'Loading…' }}
  </div>
  <div v-else-if="error" class="flex flex-col items-center gap-3 py-10 text-center text-sm" role="alert">
    <slot name="error" :error="error">
      <CircleAlert class="size-5 text-danger" aria-hidden="true" />
      <p>{{ error.userMessage }}</p>
      <Button size="sm" @click="emit('retry')">Try again</Button>
    </slot>
  </div>
  <div v-else-if="empty" class="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground">
    <slot name="empty">
      <Inbox class="size-5" aria-hidden="true" />
      <p>{{ emptyText ?? 'Nothing here yet.' }}</p>
    </slot>
  </div>
  <slot v-else />
</template>
