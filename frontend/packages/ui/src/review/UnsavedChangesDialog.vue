<script setup lang="ts">
import { computed } from 'vue';
import Button from '../primitives/Button.vue';
import Dialog from '../primitives/Dialog.vue';

const props = withDefaults(defineProps<{ open: boolean; saving?: boolean; fields?: readonly string[] }>(), { saving: false, fields: () => [] });
const emit = defineEmits<{ save: []; discard: []; cancel: [] }>();

const model = computed({
  get: () => props.open,
  set: (open: boolean) => {
    if (!open) emit('cancel');
  },
});
</script>

<template>
  <Dialog v-model:open="model" title="Save changes first?" description="This lead has edits that are not saved yet.">
    <div v-if="fields.length" class="flex flex-col gap-1 text-sm">
      <span class="text-muted-foreground">Edited fields</span>
      <ul class="flex flex-wrap gap-1.5" aria-label="Edited fields">
        <li v-for="field in fields" :key="field" class="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">{{ field }}</li>
      </ul>
    </div>
    <template #footer>
      <Button :disabled="saving" @click="emit('cancel')">Cancel</Button>
      <Button variant="danger" :disabled="saving" @click="emit('discard')">Discard</Button>
      <Button variant="primary" :pending="saving" @click="emit('save')">Save and continue</Button>
    </template>
  </Dialog>
</template>
