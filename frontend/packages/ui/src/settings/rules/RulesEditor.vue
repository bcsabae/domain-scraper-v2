<script setup lang="ts">
import { computed } from 'vue';
import { conditionSchema } from '@crm/core';
import {
  blankRule,
  combineReads,
  moveItem,
  removeItem,
  rulesComparable,
  rulesToDraft,
  toBuilder,
  useCampaign,
  useDraft,
  useFieldDefinitions,
  usePipelineStages,
  useProblemFlags,
  useQualificationRules,
  useRulesSave,
  useSavedNotice,
  useSettingsReport,
} from '@crm/vue';
import Button from '../../primitives/Button.vue';
import Input from '../../primitives/Input.vue';
import StateView from '../../parts/StateView.vue';
import JsonEditor from '../json/JsonEditor.vue';
import FormField from '../../parts/FormField.vue';
import RowControls from '../RowControls.vue';
import SaveBar from '../../parts/SaveBar.vue';
import Select from '../../primitives/Select.vue';

import ConditionBuilder from './ConditionBuilder.vue';
import { definitionFields, LEAD_BUILT_IN_FIELDS, mergeFields } from './conditionFields';

const props = defineProps<{ campaignId: string }>();

const campaign = useCampaign(() => props.campaignId);
const pipelineId = computed(() => campaign.row.value?.pipeline_id ?? null);
const stages = usePipelineStages(pipelineId);
const rules = useQualificationRules(() => props.campaignId);
const reads = combineReads(campaign, rules, stages);
const companyFields = useFieldDefinitions('company');
const contactFields = useFieldDefinitions('contact');
const enrollmentFields = useFieldDefinitions('enrollment', () => props.campaignId);

const fields = computed(() =>
  mergeFields(
    LEAD_BUILT_IN_FIELDS,
    definitionFields(companyFields.definitions.value),
    definitionFields(contactFields.definitions.value),
    definitionFields(enrollmentFields.definitions.value),
  ),
);
const stageOptions = computed(() =>
  stages.stages.value.filter((s) => s.key).map((s) => ({ value: s.key as string, label: `${s.label}${s.is_automatic ? ' (automatic)' : ''}` })),
);

const { draft } = useDraft(
  () => ({ rules: rules.rows.value, stages: stages.stages.value }),
  (source) => rulesToDraft(source.rules, source.stages),
  { identity: () => props.campaignId },
);
const baseline = computed(() => rulesComparable(rulesToDraft(rules.rows.value, stages.stages.value)));
const dirty = computed(() => rulesComparable(draft.value) !== baseline.value);
const { saved, markSaved } = useSavedNotice(dirty);
const checks = useProblemFlags();
const missingStage = computed(() => draft.value.some((rule) => !rule.stage_key));
const save = useRulesSave(() => props.campaignId, { onSuccess: markSaved });

async function submit(): Promise<boolean> {
  if (missingStage.value || checks.any.value) return false;
  return (await save.submit(draft.value)) !== null;
}

useSettingsReport({ dirty, saved, save: submit, invalid: () => missingStage.value || checks.any.value });
</script>

<template>
  <div class="flex flex-col gap-4">
    <StateView
      :loading="reads.isLoading.value"
      :error="reads.error.value"
      @retry="reads.refetch()"
    >
      <p class="text-sm text-muted-foreground">
        Rules are checked from top to bottom; the first that matches moves the lead. They only move leads in the first stage or in automatic stages.
      </p>
      <ol class="flex flex-col gap-3">
        <li v-for="(rule, index) in draft" :key="index" class="flex flex-col gap-3 rounded-md border border-border p-3">
          <div class="flex items-center justify-between">
            <span class="text-sm font-medium">Rule {{ index + 1 }}</span>
            <RowControls
              :index="index"
              :count="draft.length"
              :name="`rule ${index + 1}`"
              @move="(delta) => (draft = moveItem(draft, index, delta))"
              @remove="draft = removeItem(draft, index)"
            />
          </div>
          <div class="grid grid-cols-2 gap-3">
            <FormField :label="`Stage of rule ${index + 1}`" :error="rule.stage_key ? null : 'Choose a stage.'">
              <Select v-model="rule.stage_key" :options="stageOptions" placeholder="Choose a stage…" :invalid="!rule.stage_key" />
            </FormField>
            <FormField :label="`Outcome reason of rule ${index + 1}`" optional>
              <Input v-model="rule.outcome_reason" />
            </FormField>
          </div>
          <div class="flex flex-col gap-2">
            <div class="flex items-center justify-between">
              <span class="text-sm font-medium">Condition</span>
              <Button v-if="!rule.asJson" size="sm" variant="secondary" @click="rule.asJson = true">Edit as JSON</Button>
              <Button v-else size="sm" variant="ghost" :disabled="toBuilder(rule.condition) === null" @click="rule.asJson = false">Use the form</Button>
            </div>
            <JsonEditor
              v-if="rule.asJson"
              v-model="rule.condition"
              :schema="conditionSchema"
              :label="`Condition of rule ${index + 1}`"
              :rows="4"
              @problems="checks.report(`rule-${index}`)($event)"
            />
            <ConditionBuilder
              v-else
              v-model="rule.condition"
              :fields="fields"
              :label="`Condition of rule ${index + 1}`"
              @problems="checks.report(`rule-${index}`)($event)"
            />
            <p v-if="rule.asJson && toBuilder(rule.condition) === null" class="text-xs text-muted-foreground">
              This condition uses nesting the form cannot show, so it stays in JSON.
            </p>
          </div>
        </li>
      </ol>
      <div>
        <Button size="sm" @click="draft = [...draft, blankRule()]">Add rule</Button>
      </div>
      <p class="text-xs text-muted-foreground">Saving does not re-sort existing leads; they are sorted again at their next crawl or enrichment result.</p>
      <SaveBar
        label="Save rules"
        :pending="save.pending.value"
        :disabled="!dirty || missingStage || checks.any.value"
        :allowed="save.allowed.value"
        :saved="saved"
        :error="save.error.value"
        @save="submit"
      />
    </StateView>
  </div>
</template>
