<script setup lang="ts">
import { computed } from 'vue';
import Button from '../primitives/Button.vue';
import Dialog from '../primitives/Dialog.vue';

const props = defineProps<{ open: boolean; saving?: boolean; sections?: readonly string[]; blocked?: boolean }>();
const emit = defineEmits<{ save: []; discard: []; cancel: [] }>();

const model = computed({
  get: () => props.open,
  set: (open: boolean) => {
    if (!open) emit('cancel');
  },
});
</script>

<template>
  <Dialog v-model:open="model" title="Save changes first?" description="These sections have changes that are not saved yet:">
    <ul v-if="sections?.length" class="list-disc pl-5 text-sm">
      <li v-for="section in sections" :key="section">{{ section }}</li>
    </ul>
    <p v-if="blocked" class="mt-2 text-sm text-danger" role="alert">Some of these changes have problems. Fix them first, or discard them.</p>
    <template #footer>
      <Button :disabled="saving" @click="emit('cancel')">Cancel</Button>
      <Button variant="danger" :disabled="saving" @click="emit('discard')">Discard</Button>
      <Button variant="primary" :pending="saving" :disabled="blocked" @click="emit('save')">Save and continue</Button>
    </template>
  </Dialog>
</template>
