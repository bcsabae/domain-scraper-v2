<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Json } from '@crm/core';
import { useAction, useCompanyData, useDraft, type Rebase } from '@crm/vue';
import Button from '../primitives/Button.vue';
import ActionError from '../parts/ActionError.vue';
import FactSource from '../parts/FactSource.vue';
import FieldInput from '../parts/FieldInput.vue';
import FieldValue from '../parts/FieldValue.vue';
import StateView from '../parts/StateView.vue';
import { labeledField } from '../parts/companyFieldLabels';
import EnricherRunButton from './EnricherRunButton.vue';

type Values = Record<string, Json | undefined>;

const props = withDefaults(
  defineProps<{
    companyId: string | null | undefined;
    fieldKeys: readonly string[];
    title?: string;
    enricherId?: string | null;
    enricherLabel?: string;
  }>(),
  { title: 'Decision', enricherId: null, enricherLabel: 'Re-run registry' },
);
const emit = defineEmits<{ saved: [keys: string[]]; dirty: [dirty: boolean] }>();

const data = useCompanyData(() => props.companyId);
const save = useAction('set_fields');

const shown = computed(() =>
  props.fieldKeys.flatMap((key) => {
    const field = data.fieldsByKey.value.get(key);
    return field ? [labeledField(field)] : [];
  }),
);

const current = computed<Values>(() => (data.company.value ? Object.fromEntries(props.fieldKeys.map((key) => [key, data.value(key)])) : {}));
const same = (a: Json | undefined, b: Json | undefined) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const keepEditedValues: Rebase<Values> = (draft, previous, next) =>
  Object.fromEntries(props.fieldKeys.map((key) => [key, same(draft[key], previous[key]) ? next[key] : draft[key]]));
const { draft, reset: resetDraft } = useDraft(current, (values) => ({ ...values }), { identity: () => data.company.value?.id, rebase: keepEditedValues });

const invalid = ref<Record<string, boolean>>({});
const inputGeneration = ref(0);

function clearInputs() {
  invalid.value = {};
  inputGeneration.value += 1;
}

watch(() => data.company.value?.id, clearInputs);

const changed = computed(() =>
  Object.fromEntries(props.fieldKeys.filter((key) => !same(draft.value[key], current.value[key])).map((key) => [key, draft.value[key] ?? null])),
);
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

defineExpose({ hasChanges, isDirty, submit, reset });
</script>

<template>
  <section class="flex flex-col gap-4 rounded-md border border-border bg-surface p-4" :aria-label="title">
    <header class="flex items-center justify-between gap-2">
      <h3 class="text-base font-semibold">{{ title }}</h3>
      <slot name="header" />
    </header>
    <StateView :loading="data.companyLoading.value" :error="data.error.value" :empty="!data.company.value" empty-text="This company was not found." @retry="data.refetch()">
      <form class="flex flex-col gap-3" @submit.prevent="submit">
        <div v-for="field in shown" :key="field.key" class="grid grid-cols-[10rem_1fr] items-start gap-x-3 gap-y-1">
          <label :for="`decision-${field.key}`" class="pt-2 text-sm text-muted-foreground">{{ field.label }}</label>
          <div class="flex flex-col gap-1">
            <FieldInput
              :id="`decision-${field.key}`"
              :key="`${field.key}-${inputGeneration}`"
              v-model="draft[field.key]"
              :definition="field"
              @invalid="invalid[field.key] = $event !== null"
            />
            <span class="text-xs">
              <FactSource v-if="data.latestFact(field.key)" :definition="field" :fact="data.latestFact(field.key)!" />
              <FieldValue v-else :definition="field" :value="current[field.key]" />
            </span>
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
