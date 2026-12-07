<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Json } from '@crm/core';
import { fieldType, useAction, useCompanyData, useDraft, type Rebase } from '@crm/vue';
import Button from '../primitives/Button.vue';
import ActionError from '../parts/ActionError.vue';
import FieldInput from '../parts/FieldInput.vue';
import StateView from '../parts/StateView.vue';
import { labeledField, type LabeledField } from '../parts/companyFieldLabels';
import { formatFieldValue } from '../parts/fieldFormat';
import EnricherRunButton from './EnricherRunButton.vue';
import SourceChip from './SourceChip.vue';

type Values = Record<string, Json | undefined>;

const props = withDefaults(
  defineProps<{
    companyId: string | null | undefined;
    fieldKeys: readonly (string | readonly string[])[];
    fallbacks?: Readonly<Record<string, Json>>;
    title?: string;
    enricherId?: string | null;
    enricherLabel?: string;
  }>(),
  { fallbacks: () => ({}), title: 'Decision', enricherId: null, enricherLabel: 'Re-run registry' },
);
const emit = defineEmits<{ saved: [keys: string[]]; dirty: [dirty: boolean] }>();

const data = useCompanyData(() => props.companyId);
const save = useAction('set_fields');

const keys = computed(() => props.fieldKeys.flatMap((entry) => (typeof entry === 'string' ? [entry] : [...entry])));

const known = (key: string): LabeledField[] => {
  const field = data.fieldsByKey.value.get(key);
  return field ? [labeledField(field)] : [];
};

const rows = computed(() =>
  props.fieldKeys.map((entry) => (typeof entry === 'string' ? [entry] : entry).flatMap(known)).filter((row) => row.length > 0),
);

const current = computed<Values>(() => (data.company.value ? Object.fromEntries(keys.value.map((key) => [key, data.value(key)])) : {}));
const same = (a: Json | undefined, b: Json | undefined) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const keepEditedValues: Rebase<Values> = (draft, previous, next) =>
  Object.fromEntries(keys.value.map((key) => [key, same(draft[key], previous[key]) ? next[key] : draft[key]]));
const { draft, reset: resetDraft } = useDraft(current, (values) => ({ ...values }), { identity: () => data.company.value?.id, rebase: keepEditedValues });

const invalid = ref<Record<string, boolean>>({});
const inputGeneration = ref(0);

function clearInputs() {
  invalid.value = {};
  inputGeneration.value += 1;
}

watch(() => data.company.value?.id, clearInputs);

const changed = computed(() =>
  Object.fromEntries(keys.value.filter((key) => !same(draft.value[key], current.value[key])).map((key) => [key, draft.value[key] ?? null])),
);
const isEdited = (key: string) => key in changed.value;
const changedLabels = computed(() => rows.value.flat().filter((field) => isEdited(field.key)).map((field) => field.label));

const fallbackOf = (field: LabeledField) => {
  const fallback = props.fallbacks[field.key];
  const current = draft.value[field.key];
  if (fallback === undefined || (current !== null && current !== undefined && current !== '')) return null;
  return { value: fallback, text: formatFieldValue(fieldType(field), fallback) };
};

function applyFallback(key: string, value: Json) {
  draft.value[key] = value;
  invalid.value[key] = false;
}
const hasChanges = computed(() => Object.keys(changed.value).length > 0);
const hasInvalid = computed(() => Object.values(invalid.value).some(Boolean));
const isDirty = computed(() => hasChanges.value || hasInvalid.value);

watch(isDirty, (dirty) => emit('dirty', dirty));

async function submit(): Promise<boolean> {
  if (hasInvalid.value) return false;
  if (!props.companyId || !hasChanges.value) return true;
  const values = changed.value;
  try {
    await save.run({ p_entity: 'company', p_id: props.companyId, p_values: values });
  } catch {
    return false;
  }
  emit('saved', Object.keys(values));
  return true;
}

function reset() {
  resetDraft();
  clearInputs();
  save.reset();
}

defineExpose({ hasChanges, isDirty, changedLabels, submit, reset });
</script>

<template>
  <section class="flex flex-col gap-3 rounded-md border border-border bg-surface p-4" :aria-label="title">
    <header class="flex items-center justify-between gap-2">
      <h3 class="text-base font-semibold">{{ title }}</h3>
      <slot name="header" />
    </header>
    <StateView :loading="data.companyLoading.value" :error="data.error.value" :empty="!data.company.value" empty-text="This company was not found." @retry="data.refetch()">
      <form class="flex flex-col gap-3" @submit.prevent="submit">
        <div v-for="row in rows" :key="row.map((field) => field.key).join()" class="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-x-3 gap-y-3">
          <div v-for="field in row" :key="field.key" class="flex min-w-0 flex-col gap-1" data-field :data-edited="isEdited(field.key) || undefined">
            <div class="flex min-w-0 items-center gap-1.5">
              <label :for="`decision-${field.key}`" :title="field.label" :class="['truncate text-xs', isEdited(field.key) ? 'font-medium text-primary' : 'text-muted-foreground']">{{ field.label }}</label>
              <span v-if="isEdited(field.key)" class="size-1.5 shrink-0 rounded-full bg-primary" title="Not saved yet" />
              <SourceChip v-if="data.latestFact(field.key)" :definition="field" :fact="data.latestFact(field.key)!" />
            </div>
            <FieldInput
              :id="`decision-${field.key}`"
              :key="`${field.key}-${inputGeneration}`"
              v-model="draft[field.key]"
              :definition="field"
              @invalid="invalid[field.key] = $event !== null"
            />
            <button
              v-if="fallbackOf(field)"
              type="button"
              class="self-start text-xs text-primary hover:underline"
              :title="`Use ${fallbackOf(field)!.text}`"
              @click="applyFallback(field.key, fallbackOf(field)!.value)"
            >Use “{{ fallbackOf(field)!.text }}”</button>
          </div>
        </div>
        <slot />
        <div class="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="primary" size="sm" :disabled="!hasChanges || hasInvalid || !save.allowed.value" :pending="save.pending.value">Save</Button>
          <Button size="sm" :disabled="!isDirty || save.pending.value" @click="reset">Undo changes</Button>
          <ActionError :error="save.error.value" />
        </div>
      </form>
      <div v-if="enricherId && companyId" class="border-t border-border pt-3">
        <EnricherRunButton :enricher-id="enricherId" :company-id="companyId" :label="enricherLabel" />
      </div>
      <slot name="footer" />
    </StateView>
  </section>
</template>
