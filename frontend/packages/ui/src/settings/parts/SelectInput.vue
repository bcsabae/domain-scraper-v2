<script setup lang="ts">
export interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
}

const model = defineModel<string>({ required: true });
defineProps<{ options: readonly SelectOption[]; placeholder?: string; disabled?: boolean; invalid?: boolean }>();
</script>

<template>
  <select
    v-model="model"
    :disabled="disabled"
    :aria-invalid="invalid || undefined"
    class="h-9 w-full rounded-md border border-border bg-surface px-2 text-sm aria-invalid:border-danger disabled:bg-muted disabled:opacity-70"
  >
    <option v-if="placeholder !== undefined" value="">{{ placeholder }}</option>
    <option v-for="option in options" :key="option.value" :value="option.value" :disabled="option.disabled">{{ option.label }}</option>
  </select>
</template>
