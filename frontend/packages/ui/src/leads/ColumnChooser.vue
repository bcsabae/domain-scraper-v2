<script setup lang="ts">
import { ref } from 'vue';
import { ChevronDown, ChevronUp, Columns3 } from 'lucide-vue-next';
import Button from '../primitives/Button.vue';
import Dialog from '../primitives/Dialog.vue';
import type { LeadColumn } from './leadColumns';

const model = defineModel<readonly string[]>({ required: true });
defineProps<{ available: readonly LeadColumn[] }>();

const open = ref(false);

function toggle(id: string, shown: boolean) {
  model.value = shown ? [...model.value, id] : model.value.filter((current) => current !== id);
}

function move(id: string, step: -1 | 1) {
  const index = model.value.indexOf(id);
  const target = index + step;
  if (index < 0 || target < 0 || target >= model.value.length) return;
  const next = [...model.value];
  [next[index], next[target]] = [next[target] as string, id];
  model.value = next;
}
</script>

<template>
  <Button size="sm" @click="open = true"><Columns3 class="size-4" aria-hidden="true" />Columns</Button>
  <Dialog v-model:open="open" title="Columns" description="Choose the columns and their order.">
    <ul class="flex max-h-96 flex-col gap-1 overflow-y-auto text-sm">
      <li v-for="column in available" :key="column.id" class="flex items-center justify-between gap-2">
        <label class="flex items-center gap-2">
          <input type="checkbox" :checked="model.includes(column.id)" @change="toggle(column.id, ($event.target as HTMLInputElement).checked)" />
          {{ column.label }}
        </label>
        <span v-if="model.includes(column.id)" class="flex gap-1">
          <Button size="icon" variant="ghost" :aria-label="`Move ${column.label} earlier`" :disabled="model.indexOf(column.id) === 0" @click="move(column.id, -1)"><ChevronUp class="size-4" aria-hidden="true" /></Button>
          <Button size="icon" variant="ghost" :aria-label="`Move ${column.label} later`" :disabled="model.indexOf(column.id) === model.length - 1" @click="move(column.id, 1)"><ChevronDown class="size-4" aria-hidden="true" /></Button>
        </span>
      </li>
    </ul>
    <template #footer>
      <Button variant="primary" @click="open = false">Done</Button>
    </template>
  </Dialog>
</template>
