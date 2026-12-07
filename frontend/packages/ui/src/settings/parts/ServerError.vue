<script setup lang="ts">
import type { CrmError } from '@crm/core';

defineProps<{ error: CrmError | null }>();
</script>

<template>
  <div v-if="error" class="rounded-md border border-danger/40 bg-danger/12 px-3 py-2 text-sm text-danger" role="alert">
    <p>{{ error.userMessage }}</p>
    <p v-if="error.details" class="mt-1 text-xs break-all">Details: {{ error.details }}</p>
    <slot :error="error" />
  </div>
</template>
