<script setup lang="ts">
import { computed } from 'vue';
import { SIGNAL_KINDS, signalValueSchema } from '@crm/core';
import { useAction, useProblemFlags, useRecordDraft, useSavedNotice, useSignals } from '@crm/vue';
import Input from '../../primitives/Input.vue';
import StateView from '../../parts/StateView.vue';
import JsonEditor from '../json/JsonEditor.vue';
import FormField from '../parts/FormField.vue';
import RecordPicker from '../parts/RecordPicker.vue';
import SaveBar from '../parts/SaveBar.vue';
import { nameClash } from '../parts/nameClash';
import SelectInput from '../parts/SelectInput.vue';
import BackfillPanel from './BackfillPanel.vue';
import { signalErrors, signalToDraft, signalValues } from './signalDraft';

const KIND_LABELS: Readonly<Record<string, string>> = {
  contains: 'Contains this text (case-sensitive)',
  contains_any: 'Contains any of these texts (case-sensitive)',
  pattern: 'Matches this regular expression (case-insensitive)',
};
const targetOptions = [
  { value: 'text', label: 'Visible page text' },
  { value: 'html', label: 'Page source (HTML)' },
];

const signals = useSignals();
const { selectedId, draft, dirty } = useRecordDraft(signals.rows, signalToDraft);
const { saved, markSaved } = useSavedNotice(dirty);
const checks = useProblemFlags();

const items = computed(() => signals.rows.value.map((s) => ({ id: s.id, label: `${s.name}${s.enabled ? '' : ' (off)'}` })));
const kindOptions = SIGNAL_KINDS.map((kind) => ({ value: kind, label: KIND_LABELS[kind] ?? kind }));
const valueSchema = computed(() => signalValueSchema(draft.value.kind));
const errors = computed(() => {
  const clash = nameClash(signals.rows.value, draft.value.name, selectedId.value, 'signal');
  return { ...signalErrors(draft.value), ...(clash ? { name: clash } : {}) };
});
const save = useAction('save_signal', {
  onSuccess: (id) => {
    selectedId.value = id;
    markSaved();
  },
});

function submit() {
  void save.run({ p_values: signalValues(draft.value, selectedId.value) }).catch(() => undefined);
}
</script>

<template>
  <StateView :loading="signals.isLoading.value" :error="signals.error.value" @retry="signals.refetch()">
    <div class="flex flex-col gap-4">
      <div class="grid grid-cols-2 gap-4">
        <FormField label="Signal" tag="div">
          <RecordPicker v-model="selectedId" label="Signal" :items="items" new-label="New signal…" />
        </FormField>
        <FormField label="Name" :error="dirty ? (errors.name ?? null) : null">
          <Input v-model="draft.name" :invalid="dirty && !!errors.name" />
        </FormField>
        <FormField label="Field it fills" :error="dirty ? (errors.field_key ?? null) : null" hint="A yes/no company field; created when it does not exist.">
          <Input v-model="draft.field_key" :invalid="dirty && !!errors.field_key" />
        </FormField>
        <FormField v-if="!selectedId" label="Field label" optional hint="Used when the field is created.">
          <Input v-model="draft.label" />
        </FormField>
        <FormField label="Looks for">
          <SelectInput v-model="draft.kind" :options="kindOptions" />
        </FormField>
        <FormField label="Reads">
          <SelectInput v-model="draft.target" :options="targetOptions" />
        </FormField>
      </div>
      <FormField label="Value" tag="div" :hint="draft.kind === 'contains_any' ? 'A JSON list of texts.' : 'A JSON text in quotes.'">
        <JsonEditor v-model="draft.value" :schema="valueSchema" label="Value" :rows="3" @problems="checks.report('value')($event)" />
      </FormField>
      <div class="flex gap-6 text-sm">
        <label class="flex items-center gap-2">
          <input v-model="draft.fails_run" type="checkbox" />
          <span>A match marks the site as blocked (the crawl fails)</span>
        </label>
        <label class="flex items-center gap-2">
          <input v-model="draft.enabled" type="checkbox" />
          <span>Enabled</span>
        </label>
      </div>
      <SaveBar
        :label="selectedId ? 'Save signal' : 'Create signal'"
        :pending="save.pending.value"
        :disabled="Object.keys(errors).length > 0 || checks.any.value || (!!selectedId && !dirty)"
        :allowed="save.allowed.value"
        :saved="saved"
        :error="save.error.value"
        @save="submit"
      />
      <BackfillPanel v-if="selectedId" :signal-id="selectedId" />
    </div>
  </StateView>
</template>
