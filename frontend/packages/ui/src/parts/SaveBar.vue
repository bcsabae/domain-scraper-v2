<script setup lang="ts">
import type { CrmError } from '@crm/core';
import { usePageSave } from '@crm/vue';
import Button from '../primitives/Button.vue';
import ActionError from './ActionError.vue';

withDefaults(
  defineProps<{ label?: string; pending?: boolean; disabled?: boolean; allowed?: boolean; saved?: boolean; error?: CrmError | null; notAllowedText?: string }>(),
  { label: 'Save', pending: false, disabled: false, allowed: true, saved: false, error: null, notAllowedText: 'Your role cannot change this.' },
);
const emit = defineEmits<{ save: [] }>();
const pageSave = usePageSave();
</script>

<template>
  <div class="flex flex-col gap-2">
    <ActionError :error="error" variant="box"><slot name="error" :error="error" /></ActionError>
    <div v-if="!pageSave || !allowed || (saved && !error)" class="flex items-center justify-end gap-3">
      <span v-if="saved && !error" class="text-sm text-success" role="status">Saved.</span>
      <span v-if="!allowed" class="text-sm text-muted-foreground">{{ notAllowedText }}</span>
      <Button v-else-if="!pageSave" variant="primary" :pending="pending" :disabled="disabled" @click="emit('save')">{{ label }}</Button>
    </div>
  </div>
</template>
