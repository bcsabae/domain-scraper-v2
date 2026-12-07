<script setup lang="ts">
import type { CrmError } from '@crm/core';
import Button from '../../primitives/Button.vue';
import ServerError from './ServerError.vue';

withDefaults(
  defineProps<{ label?: string; pending?: boolean; disabled?: boolean; allowed?: boolean; saved?: boolean; error?: CrmError | null; notAllowedText?: string }>(),
  { label: 'Save', pending: false, disabled: false, allowed: true, saved: false, error: null, notAllowedText: 'Your role cannot change this.' },
);
const emit = defineEmits<{ save: [] }>();
</script>

<template>
  <div class="flex flex-col gap-2">
    <ServerError :error="error"><slot name="error" :error="error" /></ServerError>
    <div class="flex items-center justify-end gap-3">
      <span v-if="saved && !error" class="text-sm text-success" role="status">Saved.</span>
      <span v-if="!allowed" class="text-sm text-muted-foreground">{{ notAllowedText }}</span>
      <Button v-else variant="primary" :pending="pending" :disabled="disabled" @click="emit('save')">{{ label }}</Button>
    </div>
  </div>
</template>
