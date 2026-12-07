<script setup lang="ts">
import { computed } from 'vue';
import { ENRICHER_KINDS, ENRICHER_TRIGGERS, enricherConfigSchema, enricherWritesSchema, optionalConditionSchema } from '@crm/core';
import { useAction, useEnrichers, useProblemFlags, useRecordDraft, useSavedNotice } from '@crm/vue';
import Input from '../../primitives/Input.vue';
import StateView from '../../parts/StateView.vue';
import JsonEditor from '../json/JsonEditor.vue';
import FormField from '../parts/FormField.vue';
import RecordPicker from '../parts/RecordPicker.vue';
import SaveBar from '../parts/SaveBar.vue';
import { nameClash } from '../parts/nameClash';
import SelectInput from '../parts/SelectInput.vue';
import { enricherToDraft, enricherValues } from './enricherDraft';

const KIND_LABELS: Readonly<Record<string, string>> = { registry: 'Registry lookup', ai_prompt: 'AI prompt', maps: 'Maps search' };
const TRIGGER_LABELS: Readonly<Record<string, string>> = {
  manual: 'Only when run by hand',
  after_crawl: 'After every successful crawl',
  on_create: 'When a company is created',
  schedule: 'On a schedule',
};

const enrichers = useEnrichers();
const { selectedId, draft, dirty } = useRecordDraft(enrichers.rows, enricherToDraft);
const { saved, markSaved } = useSavedNotice(dirty);
const checks = useProblemFlags();

const items = computed(() => enrichers.rows.value.map((e) => ({ id: e.id, label: `${e.name}${e.enabled ? '' : ' (off)'}` })));
const kindOptions = ENRICHER_KINDS.map((kind) => ({ value: kind, label: KIND_LABELS[kind] ?? kind }));
const triggerOptions = ENRICHER_TRIGGERS.map((trigger) => ({ value: trigger, label: TRIGGER_LABELS[trigger] ?? trigger }));
const nameProblem = computed(() => (draft.value.name.trim() ? nameClash(enrichers.rows.value, draft.value.name, selectedId.value, 'enricher') : 'Give the enricher a name.'));
const save = useAction('save_enricher', {
  onSuccess: (id) => {
    selectedId.value = id;
    markSaved();
  },
});

function submit() {
  void save.run({ p_values: enricherValues(draft.value, selectedId.value) }).catch(() => undefined);
}
</script>

<template>
  <StateView :loading="enrichers.isLoading.value" :error="enrichers.error.value" @retry="enrichers.refetch()">
    <div class="flex flex-col gap-4">
      <div class="grid grid-cols-2 gap-4">
        <FormField label="Enricher" tag="div">
          <RecordPicker v-model="selectedId" label="Enricher" :items="items" new-label="New enricher…" />
        </FormField>
        <FormField label="Name" :error="dirty ? nameProblem : null">
          <Input v-model="draft.name" :invalid="dirty && !!nameProblem" />
        </FormField>
        <FormField label="Kind" :hint="selectedId ? 'The kind is fixed after creation.' : null">
          <SelectInput v-model="draft.kind" :options="kindOptions" :disabled="!!selectedId" />
        </FormField>
        <FormField label="Runs">
          <SelectInput v-model="draft.trigger" :options="triggerOptions" />
        </FormField>
        <FormField label="Refresh after" optional hint="For example 30 days. Empty: runs again every time.">
          <Input v-model="draft.refresh_after" />
        </FormField>
        <label class="flex items-center gap-2 self-end pb-2 text-sm">
          <input v-model="draft.enabled" type="checkbox" />
          <span>Enabled</span>
        </label>
      </div>
      <FormField label="Settings" tag="div" hint="Must name a provider. Unknown keys are ignored by the worker.">
        <JsonEditor v-model="draft.config" :schema="enricherConfigSchema" label="Settings" :rows="12" @problems="checks.report('config')($event)" />
      </FormField>
      <div class="grid grid-cols-2 gap-4">
        <FormField label="Condition" tag="div" hint="When it may run for a company; null or {} runs for every company.">
          <JsonEditor v-model="draft.condition" :schema="optionalConditionSchema" label="Condition" :rows="5" @problems="checks.report('condition')($event)" />
        </FormField>
        <FormField label="Writes" tag="div" hint="The field keys this enricher may fill.">
          <JsonEditor v-model="draft.writes" :schema="enricherWritesSchema" label="Writes" :rows="5" @problems="checks.report('writes')($event)" />
        </FormField>
      </div>
      <SaveBar
        :label="selectedId ? 'Save enricher' : 'Create enricher'"
        :pending="save.pending.value"
        :disabled="!!nameProblem || checks.any.value || (!!selectedId && !dirty)"
        :allowed="save.allowed.value"
        :saved="saved"
        :error="save.error.value"
        @save="submit"
      />
    </div>
  </StateView>
</template>
