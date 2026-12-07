<script setup lang="ts" generic="K extends string">
import { ChevronDown } from 'lucide-vue-next';
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui';
import { ref, watch } from 'vue';
import Button from '../primitives/Button.vue';

export interface MoreMenuItem<T> {
  readonly key: T;
  readonly label: string;
}

const props = withDefaults(defineProps<{ items: readonly MoreMenuItem<K>[]; disabled?: boolean; pending?: boolean }>(), { disabled: false, pending: false });
const emit = defineEmits<{ choose: [key: K] }>();

const open = ref(false);
watch(
  () => props.disabled || props.pending,
  (locked) => {
    if (locked) open.value = false;
  },
);

function choose(key: K) {
  open.value = false;
  emit('choose', key);
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger as-child>
      <Button size="sm" :disabled="disabled" :pending="pending">More<ChevronDown class="size-4" aria-hidden="true" /></Button>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent align="start" :side-offset="4" class="z-50 flex min-w-48 flex-col gap-1 rounded-md border border-border bg-surface p-1 shadow-md">
        <Button v-for="item in items" :key="item.key" size="sm" variant="ghost" class="justify-start" @click="choose(item.key)">{{ item.label }}</Button>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
