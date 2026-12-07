<script setup lang="ts">
import { cn } from '../cn';

export interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
}

const model = defineModel<string>({ required: true });
withDefaults(defineProps<{ options: readonly SelectOption[]; placeholder?: string; disabled?: boolean; invalid?: boolean; size?: 'sm' | 'md'; class?: string }>(), {
  placeholder: undefined,
  size: 'md',
  class: '',
});
</script>

<template>
  <select
    v-model="model"
    :disabled="disabled"
    :aria-invalid="invalid || undefined"
    :class="
      cn(
        'w-full rounded-md border border-border bg-surface px-2 text-sm aria-invalid:border-danger disabled:bg-muted disabled:opacity-70',
        size === 'sm' ? 'h-8' : 'h-9',
        $props.class,
      )
    "
  >
    <option v-if="placeholder !== undefined" value="">{{ placeholder }}</option>
    <option v-for="option in options" :key="option.value" :value="option.value" :disabled="option.disabled">{{ option.label }}</option>
  </select>
</template>
