<script setup lang="ts">
import type { CrmError } from '@crm/core';
import { cn } from '../cn';

withDefaults(defineProps<{ error: CrmError | null | undefined; variant?: 'inline' | 'block' | 'box'; class?: string }>(), { variant: 'inline', class: '' });
</script>

<template>
  <div
    v-if="error && variant === 'box'"
    :class="cn('rounded-md border border-danger/40 bg-danger/12 px-3 py-2 text-sm text-danger', $props.class)"
    role="alert"
  >
    <p>{{ error.userMessage }}</p>
    <p v-if="error.details" class="mt-1 text-xs break-all">Details: {{ error.details }}</p>
    <slot :error="error" />
  </div>
  <p v-else-if="error && variant === 'block'" :class="cn('text-sm text-danger', $props.class)" role="alert">{{ error.userMessage }}<slot :error="error" /></p>
  <span v-else-if="error" :class="cn('text-xs text-danger', $props.class)" role="alert">{{ error.userMessage }}<slot :error="error" /></span>
</template>
