<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  blankStage,
  campaignsUsingKeys,
  moveItem,
  pipelineErrors,
  pipelineToDraft,
  pipelineWarnings,
  removedStageKeys,
  removeItem,
  STAGE_KINDS,
  stageKeyError,
  useCampaigns,
  useDraft,
  usePipelineSave,
  usePipelineStages,
  usePipelines,
  useSavedNotice,
  useSettingsReport,
} from '@crm/vue';
import Badge from '../../primitives/Badge.vue';
import Button from '../../primitives/Button.vue';
import Input from '../../primitives/Input.vue';
import StateView from '../../parts/StateView.vue';
import FormField from '../../parts/FormField.vue';
import RecordPicker from '../../parts/RecordPicker.vue';
import RowControls from '../RowControls.vue';
import SaveBar from '../../parts/SaveBar.vue';
import Select from '../../primitives/Select.vue';
import { nameClash } from '../nameClash';
import AdvancedToggle from '../AdvancedToggle.vue';

import { PIPELINE_PROBLEMS, PIPELINE_WARNINGS, STAGE_KEY_PROBLEMS } from '../settingsText';

const pipelineId = defineModel<string | null>('pipelineId', { default: null });
const props = withDefaults(defineProps<{ fixed?: boolean }>(), { fixed: false });

const pipelines = usePipelines();
const stages = usePipelineStages(pipelineId);
const campaigns = useCampaigns();
const pipeline = computed(() => pipelines.rows.value.find((p) => p.id === pipelineId.value) ?? null);
const isNew = computed(() => !pipelineId.value);
const { draft, dirty } = useDraft(
  () => ({ pipeline: pipeline.value, stages: isNew.value ? [] : stages.stages.value }),
  (source) => pipelineToDraft(source.pipeline, source.stages),
  { identity: pipelineId },
);
const { saved, markSaved } = useSavedNotice(dirty);

const items = computed(() => pipelines.rows.value.map((p) => ({ id: p.id, label: `${p.name} (${p.kind})` })));
const kindOptions = STAGE_KINDS.map((kind) => ({ value: kind, label: kind[0]?.toUpperCase() + kind.slice(1) }));
const pipelineKinds = [
  { value: 'outreach', label: 'Outreach: holds leads' },
  { value: 'sales', label: 'Sales: holds deals' },
];

const nameError = computed(() => nameClash(pipelines.rows.value, draft.value.name, pipelineId.value, 'pipeline'));
const problems = computed(() => pipelineErrors(draft.value, isNew.value).map((problem) => PIPELINE_PROBLEMS[problem]));
const errors = computed(() => [...problems.value, ...(nameError.value ? [nameError.value] : [])]);
const warnings = computed(() => pipelineWarnings(draft.value).map((warning) => PIPELINE_WARNINGS[warning]));
const keyProblem = (index: number) => {
  const problem = stageKeyError(draft.value.stages, index);
  return problem ? STAGE_KEY_PROBLEMS[problem] : null;
};
const removed = computed(() => (isNew.value ? [] : removedStageKeys(draft.value, stages.stages.value)));
const affectedCampaigns = computed(() =>
  campaignsUsingKeys(campaigns.rows.value.filter((c) => c.pipeline_id === pipelineId.value), removed.value),
);

const save = usePipelineSave({
  onSuccess: (id) => {
    pipelineId.value = id;
    markSaved();
  },
});

function addStage() {
  draft.value.stages = [...draft.value.stages, blankStage()];
}

async function submit(): Promise<boolean> {
  if (errors.value.length) return false;
  return (await save.submit(draft.value, pipelineId.value)) !== null;
}

useSettingsReport({ dirty, saved, save: submit, invalid: () => errors.value.length > 0 });

const showKeys = ref(false);
const keysShown = computed(() => showKeys.value || draft.value.stages.some((stage) => !stage.saved));
const keyVisible = (stage: { saved: boolean }) => !stage.saved || showKeys.value;
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="grid grid-cols-3 gap-4">
      <FormField v-if="!props.fixed" label="Pipeline" tag="div">
        <RecordPicker v-model="pipelineId" label="Pipeline" :items="items" new-label="New pipeline…" />
      </FormField>
      <FormField label="Name" :error="nameError" :hint="isNew ? null : 'Renaming keeps every stage and lead.'">
        <Input v-model="draft.name" :invalid="!!nameError" />
      </FormField>
      <FormField label="Kind" :hint="isNew ? null : 'The kind cannot change after creation.'">
        <Select v-model="draft.kind" :options="pipelineKinds" :disabled="!isNew" />
      </FormField>
    </div>
    <StateView v-if="!isNew" :loading="stages.isLoading.value" :error="stages.error.value" @retry="stages.refetch()" />
    <table class="w-full text-sm">
      <thead class="text-left text-muted-foreground">
        <tr class="border-b border-border">
          <th class="py-2 pr-2 font-medium">Label</th>
          <th v-if="keysShown" class="py-2 pr-2 font-medium">Key</th>
          <th class="py-2 pr-2 font-medium">Kind</th>
          <th class="py-2 pr-2 font-medium">Automatic</th>
          <th class="py-2 font-medium"><span class="sr-only">Order and remove</span></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(stage, index) in draft.stages" :key="index" class="border-b border-border align-top">
          <td class="py-2 pr-2">
            <Input v-model="stage.label" :aria-label="`Label of stage ${index + 1}`" :placeholder="stage.key" />
            <Badge v-if="index === draft.stages.findIndex((s) => s.kind === 'open')" tone="info" class="mt-1">Start stage</Badge>
          </td>
          <td v-if="keysShown" class="py-2 pr-2">
            <Input
              v-if="keyVisible(stage)"
              v-model="stage.key"
              :aria-label="`Key of stage ${index + 1}`"
              :disabled="stage.saved"
              :invalid="!!keyProblem(index)"
              :title="stage.saved ? 'Saved keys stay: rules, settings and leads use them.' : undefined"
            />
            <span v-if="keyProblem(index)" class="text-xs text-danger">{{ keyProblem(index) }}</span>
          </td>
          <td class="py-2 pr-2">
            <Select v-model="stage.kind" :options="kindOptions" :aria-label="`Kind of stage ${index + 1}`" />
          </td>
          <td class="py-2 pr-2">
            <label class="flex h-9 items-center gap-2">
              <input v-model="stage.is_automatic" type="checkbox" :aria-label="`Stage ${index + 1} is automatic`" />
              <span class="text-muted-foreground">Rules may re-sort</span>
            </label>
          </td>
          <td class="py-2">
            <RowControls
              :index="index"
              :count="draft.stages.length"
              :name="`stage ${stage.label || stage.key || index + 1}`"
              @move="(delta) => (draft.stages = moveItem(draft.stages, index, delta))"
              @remove="draft.stages = removeItem(draft.stages, index)"
            />
          </td>
        </tr>
      </tbody>
    </table>
    <div class="flex items-center justify-between gap-3">
      <Button size="sm" @click="addStage">Add stage</Button>
      <AdvancedToggle v-model="showKeys" label="Advanced: show stage keys" />
    </div>
    <ul v-if="warnings.length || removed.length" class="flex flex-col gap-1 text-sm">
      <li v-for="warning in warnings" :key="warning" class="text-muted-foreground">{{ warning }}</li>
      <li v-if="removed.length" class="text-muted-foreground">Saving removes: {{ removed.join(', ') }}. Stages that still have leads, deals or rules cannot be removed.</li>
      <li v-if="affectedCampaigns.length" class="text-muted-foreground">
        These campaigns move leads into a removed stage and stop doing so: {{ affectedCampaigns.join(', ') }}.
      </li>
    </ul>
    <p v-if="problems.length && dirty" class="text-sm text-danger">{{ problems.join(' ') }}</p>
    <SaveBar
      :label="isNew ? 'Create pipeline' : 'Save stages'"
      :pending="save.pending.value"
      :disabled="errors.length > 0 || (!isNew && !dirty)"
      :allowed="save.allowed.value"
      :saved="saved"
      :error="save.error.value"
      @save="submit"
    >
      <template #error="{ error }">
        <p v-if="error?.reason === 'stage_in_use' && removed.length" class="mt-1 text-xs">Still in use among: {{ removed.join(', ') }}. Keep them or move their leads first.</p>
      </template>
    </SaveBar>
  </div>
</template>
