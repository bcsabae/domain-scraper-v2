<script setup lang="ts">
import { computed } from 'vue';
import SelectInput from './SelectInput.vue';

const model = defineModel<string | null>({ required: true });
const props = defineProps<{ items: readonly { readonly id: string; readonly label: string }[]; newLabel?: string; label: string; placeholder?: string }>();

const NEW = '__new';
const value = computed({
  get: () => model.value ?? (props.newLabel ? NEW : ''),
  set: (next: string) => (model.value = next === NEW || next === '' ? null : next),
});
const options = computed(() => [
  ...(props.newLabel ? [{ value: NEW, label: props.newLabel }] : []),
  ...props.items.map((item) => ({ value: item.id, label: item.label })),
]);
</script>

<template>
  <SelectInput v-model="value" :options="options" :placeholder="newLabel ? undefined : (placeholder ?? 'Choose…')" :aria-label="label" />
</template>
