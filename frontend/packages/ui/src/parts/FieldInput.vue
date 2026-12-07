<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Json } from '@crm/core';
import { fieldChoices, fieldType, type FieldDefinition } from '@crm/vue';
import Input from '../primitives/Input.vue';
import { inputText, parseFieldInput } from './fieldFormat';

const props = defineProps<{ definition: Pick<FieldDefinition, 'type' | 'options' | 'label'>; id?: string }>();
const model = defineModel<Json | undefined>({ default: null });
const emit = defineEmits<{ invalid: [reason: string | null] }>();

const type = computed(() => fieldType(props.definition));
const choices = computed(() => fieldChoices(props.definition));
const text = ref(inputText(type.value, model.value));
const problem = ref<string | null>(null);

let lastEmitted: Json | undefined = model.value;

watch(model, (value) => {
  if (value === lastEmitted) return;
  lastEmitted = value;
  text.value = inputText(type.value, value);
  problem.value = null;
});

function commitText(next: string) {
  text.value = next;
  const parsed = parseFieldInput(type.value, next);
  problem.value = parsed.ok ? null : parsed.reason;
  emit('invalid', problem.value);
  if (!parsed.ok) return;
  lastEmitted = parsed.value;
  model.value = parsed.value;
}

const boolValue = computed(() => (model.value === true ? 'true' : model.value === false ? 'false' : ''));

function commitBool(next: string) {
  model.value = next === '' ? null : next === 'true';
}
</script>

<template>
  <div class="flex flex-col gap-1">
    <select
      v-if="type === 'boolean'"
      :id="id"
      :aria-label="definition.label"
      :value="boolValue"
      class="h-9 rounded-md border border-border bg-surface px-2 text-sm"
      @change="commitBool(($event.target as HTMLSelectElement).value)"
    >
      <option value="">—</option>
      <option value="true">Yes</option>
      <option value="false">No</option>
    </select>
    <select
      v-else-if="type === 'select'"
      :id="id"
      :aria-label="definition.label"
      :value="typeof model === 'string' ? model : ''"
      class="h-9 rounded-md border border-border bg-surface px-2 text-sm"
      @change="model = ($event.target as HTMLSelectElement).value || null"
    >
      <option value="">—</option>
      <option v-for="choice in choices" :key="choice" :value="choice">{{ choice }}</option>
    </select>
    <Input
      v-else
      :id="id"
      :aria-label="definition.label"
      :type="type === 'date' ? 'date' : type === 'url' ? 'url' : 'text'"
      :inputmode="type === 'number' ? 'decimal' : undefined"
      :model-value="text"
      :invalid="problem !== null"
      @update:model-value="commitText"
    />
    <p v-if="problem" class="text-xs text-danger" role="alert">{{ problem }}</p>
  </div>
</template>
