<script setup lang="ts">
import { computed, ref } from 'vue';
import { blankOutcomeReason, isOutcomeStage, removeItem, useOutcomeReasonsEditor, usePipelineStages } from '@crm/vue';
import Button from '../../primitives/Button.vue';
import Input from '../../primitives/Input.vue';
import Textarea from '../../primitives/Textarea.vue';
import StateView from '../../parts/StateView.vue';
import FormField from '../../parts/FormField.vue';
import SaveBar from '../../parts/SaveBar.vue';
import Select from '../../primitives/Select.vue';
import AdvancedToggle from '../AdvancedToggle.vue';

const props = defineProps<{ campaignId: string }>();

const { view, draft, dirty, saved, submit } = useOutcomeReasonsEditor(() => props.campaignId);
const pipeline = usePipelineStages(() => view.campaign.value?.pipeline_id ?? null);
const stages = computed(() => pipeline.stages.value);

const labelOf = (key: string) => stages.value.find((s) => s.key === key)?.label ?? key;
const addable = computed(() => {
  const used = new Set(draft.value.map((row) => row.stage_key));
  const free = stages.value.filter((s) => s.key && !used.has(s.key));
  const outcome = free
    .filter((s) => isOutcomeStage(s, s.isStart))
    .sort((a, b) => Number(b.kind === 'lost') - Number(a.kind === 'lost'));
  const other = free.filter((s) => !outcome.includes(s));
  return [
    ...outcome.map((s) => ({ value: s.key as string, label: `${s.label} (${s.kind})` })),
    ...other.map((s) => ({ value: s.key as string, label: `${s.label} (${s.kind}${s.is_automatic ? ', automatic' : ''})` })),
  ];
});
const toAdd = ref('');
const showKeys = ref(false);

function add() {
  if (!toAdd.value) return;
  draft.value = [...draft.value, blankOutcomeReason(toAdd.value)];
  toAdd.value = '';
}
</script>

<template>
  <StateView :loading="view.isLoading.value" :error="view.error.value">
    <div class="flex flex-col gap-4">
      <p v-if="draft.length === 0" class="text-sm text-muted-foreground">No stage asks for a reason yet.</p>
      <div v-for="(row, index) in draft" :key="row.stage_key" class="flex flex-col gap-3 rounded-md border border-border p-3">
        <div class="flex items-center justify-between">
          <span class="text-sm font-medium">{{ labelOf(row.stage_key) }}<span v-if="showKeys" class="font-normal text-muted-foreground"> ({{ row.stage_key }})</span></span>
          <Button size="sm" variant="secondary" @click="draft = removeItem(draft, index)">Remove reasons for {{ labelOf(row.stage_key) }}</Button>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <FormField :label="`Question for ${labelOf(row.stage_key)}`" optional>
            <Input v-model="row.title" placeholder="Why?" />
          </FormField>
          <FormField :label="`Field label for ${labelOf(row.stage_key)}`" optional>
            <Input v-model="row.label" placeholder="Reason" />
          </FormField>
        </div>
        <FormField :label="`Choices for ${labelOf(row.stage_key)}`" optional hint="One per line. People can still write another reason.">
          <Textarea v-model="row.choices" :rows="4" />
        </FormField>
        <label class="flex items-center gap-2 text-sm">
          <input v-model="row.required" type="checkbox" />
          <span>A reason is required for {{ labelOf(row.stage_key) }}</span>
        </label>
      </div>
      <div class="flex items-center gap-2">
        <Select v-model="toAdd" :options="addable" placeholder="Choose a stage…" class="max-w-xs" aria-label="Stage to ask a reason for" />
        <Button size="sm" :disabled="!toAdd" @click="add">Ask for a reason</Button>
        <AdvancedToggle v-model="showKeys" label="Advanced: show stage keys" class="ml-auto" />
      </div>
      <SaveBar
        label="Save reasons"
        :pending="view.pending.value"
        :disabled="!dirty"
        :allowed="view.allowed.value"
        :saved="saved"
        :error="view.saveError.value"
        @save="submit"
      />
    </div>
  </StateView>
</template>
