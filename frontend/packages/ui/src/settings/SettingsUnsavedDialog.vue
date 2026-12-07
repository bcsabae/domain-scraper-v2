<script setup lang="ts">
import { computed } from 'vue';
import Button from '../primitives/Button.vue';
import Dialog from '../primitives/Dialog.vue';

const props = defineProps<{ open: boolean; saving?: boolean }>();
const emit = defineEmits<{ save: []; discard: []; cancel: [] }>();

const model = computed({
  get: () => props.open,
  set: (open: boolean) => {
    if (!open) emit('cancel');
  },
});
</script>

<template>
  <Dialog v-model:open="model" title="Save changes first?" description="Some settings on this page have changes that are not saved yet.">
    <template #footer>
      <Button :disabled="saving" @click="emit('cancel')">Cancel</Button>
      <Button variant="danger" :disabled="saving" @click="emit('discard')">Discard</Button>
      <Button variant="primary" :pending="saving" @click="emit('save')">Save and continue</Button>
    </template>
  </Dialog>
</template>
