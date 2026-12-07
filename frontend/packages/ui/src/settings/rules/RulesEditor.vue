<script setup lang="ts">
import { computed } from 'vue';
import { conditionSchema } from '@crm/core';
import {
  useAction,
  useCampaignRow,
  useDraft,
  useFieldDefinitions,
  useProblemFlags,
  useQualificationRules,
  useSavedNotice,
  useStages,
} from '@crm/vue';
import Button from '../../primitives/Button.vue';
import Input from '../../primitives/Input.vue';
import StateView from '../../parts/StateView.vue';
import JsonEditor from '../json/JsonEditor.vue';
import FormField from '../parts/FormField.vue';
import RowControls from '../parts/RowControls.vue';
import SaveBar from '../parts/SaveBar.vue';
import SelectInput from '../parts/SelectInput.vue';
import { moveItem, removeItem } from '../parts/listEdit';
import ConditionBuilder from './ConditionBuilder.vue';
import { definitionFields, LEAD_BUILT_IN_FIELDS, mergeFields } from './conditionFields';
import { toBuilder } from './conditionModel';
import { blankRule, rulesComparable, rulesPayload, rulesToDraft } from './rulesDraft';

const props = defineProps<{ campaignId: string }>();

const campaign = useCampaignRow(() => props.campaignId);
const pipelineId = computed(() => campaign.row.value?.pipeline_id ?? null);
const stages = useStages(pipelineId);
const rules = useQualificationRules(() => props.campaignId);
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
  stages.rows.value.filter((s) => s.key).map((s) => ({ value: s.key as string, label: `${s.label}${s.is_automatic ? ' (automatic)' : ''}` })),
);

const { draft } = useDraft(() => ({ rules: rules.rows.value, stages: stages.rows.value }), (source) => rulesToDraft(source.rules, source.stages), () => props.campaignId);
const baseline = computed(() => rulesComparable(rulesToDraft(rules.rows.value, stages.rows.value)));
const dirty = computed(() => rulesComparable(draft.value) !== baseline.value);
const { saved, markSaved } = useSavedNotice(dirty);
const checks = useProblemFlags();
const missingStage = computed(() => draft.value.some((rule) => !rule.stage_key));
const save = useAction('save_qualification_rules', { onSuccess: markSaved });

function submit() {
  void save.run({ p_campaign_id: props.campaignId, p_rules: rulesPayload(draft.value) }).catch(() => undefined);
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <StateView
      :loading="campaign.isLoading.value || rules.isLoading.value || stages.isLoading.value"
      :error="campaign.error.value ?? rules.error.value ?? stages.error.value"
      @retry="rules.refetch()"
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
              <SelectInput v-model="rule.stage_key" :options="stageOptions" placeholder="Choose a stage…" :invalid="!rule.stage_key" />
            </FormField>
            <FormField :label="`Outcome reason of rule ${index + 1}`" optional>
              <Input v-model="rule.outcome_reason" />
            </FormField>
          </div>
          <div class="flex flex-col gap-2">
            <div class="flex items-center justify-between">
              <span class="text-sm font-medium">Condition</span>
              <Button v-if="!rule.asJson" size="sm" variant="ghost" @click="rule.asJson = true">Edit as JSON</Button>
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
