<script setup lang="ts">
import Button from '../primitives/Button.vue';
import Dialog from '../primitives/Dialog.vue';

const open = defineModel<boolean>('open', { default: false });
defineProps<{ title: string; text?: string; confirmLabel?: string; destructive?: boolean; pending?: boolean }>();
const emit = defineEmits<{ confirm: [] }>();
</script>

<template>
  <Dialog v-model:open="open" :title="title" :description="text">
    <slot />
    <template #footer>
      <Button :disabled="pending" @click="open = false">Cancel</Button>
      <Button :variant="destructive ? 'danger' : 'primary'" :pending="pending" @click="emit('confirm')">{{ confirmLabel ?? 'Confirm' }}</Button>
    </template>
  </Dialog>
</template>
