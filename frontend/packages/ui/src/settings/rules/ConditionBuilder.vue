<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue';
import { CONDITION_OPS, VALUELESS_OPS, type Json } from '@crm/core';
import { blankTest, emptyBuilder, fromBuilder, moveItem, removeItem, testProblem, toBuilder, type BuilderState, type TestRow } from '@crm/vue';
import Button from '../../primitives/Button.vue';
import Input from '../../primitives/Input.vue';
import RowControls from '../RowControls.vue';
import Select from '../../primitives/Select.vue';

import type { ConditionField } from './conditionFields';
import { TEST_PROBLEMS } from '../settingsText';

const props = defineProps<{ fields: readonly ConditionField[]; label: string }>();
const model = defineModel<Json>({ required: true });
const emit = defineEmits<{ problems: [problems: readonly string[]] }>();

const OP_LABELS: Readonly<Record<string, string>> = {
  eq: 'is',
  neq: 'is not',
  in: 'is one of',
  contains: 'contains',
  gt: 'is more than',
  gte: 'is at least',
  lt: 'is less than',
  lte: 'is at most',
  exists: 'has a value',
  missing: 'has no value',
};
const opOptions = CONDITION_OPS.map((op) => ({ value: op, label: OP_LABELS[op] ?? op }));
const matchOptions = [
  { value: 'all', label: 'all of these' },
  { value: 'any', label: 'any of these' },
];
const listId = useId();

const state = ref<BuilderState>(toBuilder(model.value) ?? emptyBuilder());
let lastEmitted = JSON.stringify(model.value);

const byKey = computed(() => new Map(props.fields.map((field) => [field.key, field])));
const problems = computed(() =>
  state.value.tests.map((row) => {
    const problem = testProblem(row);
    return problem ? TEST_PROBLEMS[problem] : null;
  }),
);

function fieldChanged(row: TestRow) {
  const field = byKey.value.get(row.field.trim());
  if (field && field.type !== row.type) {
    row.type = field.type;
    row.text = '';
  }
}

function valuePlaceholder(row: TestRow): string {
  if (row.op === 'in') return 'a, b, c';
  return (byKey.value.get(row.field)?.choices ?? []).join(' / ') || 'Value';
}

const messages = computed(() => problems.value.filter((p): p is string => p !== null));

watch(messages, (next) => emit('problems', next), { immediate: true });

watch(
  state,
  (next) => {
    const value = fromBuilder(next);
    const serialized = JSON.stringify(value);
    if (messages.value.length || serialized === lastEmitted) return;
    lastEmitted = serialized;
    model.value = value;
  },
  { deep: true },
);

onBeforeUnmount(() => emit('problems', []));

watch(model, (value) => {
  const serialized = JSON.stringify(value);
  if (serialized === lastEmitted) return;
  lastEmitted = serialized;
  state.value = toBuilder(value) ?? emptyBuilder();
});
</script>

<template>
  <div class="flex flex-col gap-2 text-sm" role="group" :aria-label="label">
    <p v-if="state.tests.length === 0" class="text-muted-foreground">Matches every lead.</p>
    <div v-if="state.tests.length > 1" class="flex items-center gap-2">
      <span>Match</span>
      <Select v-model="state.match" :options="matchOptions" class="w-40" :aria-label="`${label}: match`" />
    </div>
    <datalist :id="listId">
      <option v-for="field in fields" :key="field.key" :value="field.key">{{ field.label }}</option>
    </datalist>
    <div v-for="(row, index) in state.tests" :key="index" class="flex flex-col gap-1">
      <div class="grid grid-cols-[minmax(0,35fr)_minmax(0,20fr)_minmax(0,35fr)_auto] items-center gap-2" role="group" :aria-label="`${label}: test ${index + 1} row`">
        <Input v-model="row.field" :list="listId" :aria-label="`${label}: field ${index + 1}`" placeholder="Field, such as crawl_status" @update:model-value="fieldChanged(row)" />
        <Select v-model="row.op" :options="opOptions" :aria-label="`${label}: test ${index + 1}`" />
        <span v-if="VALUELESS_OPS.includes(row.op)" class="text-muted-foreground">No value needed.</span>
        <Select
          v-else-if="row.type === 'boolean' && row.op !== 'in'"
          v-model="row.text"
          :options="[
            { value: 'true', label: 'Yes' },
            { value: 'false', label: 'No' },
          ]"
          placeholder="Choose…"
          :aria-label="`${label}: value ${index + 1}`"
        />
        <Input
          v-else
          v-model="row.text"
          :inputmode="row.type === 'number' ? 'decimal' : undefined"
          :placeholder="valuePlaceholder(row)"
          :aria-label="`${label}: value ${index + 1}`"
          :invalid="!!problems[index]"
        />
        <RowControls
          :index="index"
          :count="state.tests.length"
          :name="`test ${index + 1}`"
          @move="(delta) => (state.tests = moveItem(state.tests, index, delta))"
          @remove="state.tests = removeItem(state.tests, index)"
        />
      </div>
      <span v-if="problems[index]" class="text-xs text-danger">{{ problems[index] }}</span>
    </div>
    <div>
      <Button size="sm" variant="secondary" @click="state.tests = [...state.tests, blankTest()]">Add test</Button>
    </div>
  </div>
</template>
