<script setup lang="ts">
import { computed } from 'vue';
import {
  blankStep,
  combineReads,
  moveItem,
  removeItem,
  sequenceWarnings,
  stepProblem,
  stepsToDraft,
  useDraft,
  useSavedNotice,
  useSequenceSave,
  useSequenceSteps,
  useSettingsReport,
  useTemplates,
} from '@crm/vue';
import Button from '../../primitives/Button.vue';
import Input from '../../primitives/Input.vue';
import StateView from '../../parts/StateView.vue';
import RowControls from '../RowControls.vue';
import SaveBar from '../../parts/SaveBar.vue';
import Select from '../../primitives/Select.vue';

import { SEQUENCE_WARNINGS, STEP_PROBLEMS } from '../settingsText';

const props = defineProps<{ campaignId: string }>();

const steps = useSequenceSteps(() => props.campaignId);
const templates = useTemplates();
const { draft, dirty } = useDraft(
  () => ({ steps: steps.rows.value, versions: templates.rows.value }),
  (source) => stepsToDraft(source.steps, source.versions),
  { identity: () => props.campaignId },
);
const reads = combineReads(steps, templates);
const { saved, markSaved } = useSavedNotice(dirty);

const templateOptions = computed(() =>
  templates.families.value.map((family) => ({ value: family.key, label: family.active ? family.key : `${family.key} (no active version)` })),
);
const channelOptions = [
  { value: 'email', label: 'Email' },
  { value: 'call', label: 'Call task' },
];
const problems = computed(() =>
  draft.value.map((step) => {
    const problem = stepProblem(step);
    return problem ? STEP_PROBLEMS[problem] : null;
  }),
);
const warnings = computed(() => sequenceWarnings(draft.value).map((warning) => SEQUENCE_WARNINGS[warning]));
const STEP_GRID = 'grid grid-cols-[4rem_10rem_13rem_minmax(0,1fr)_auto] items-center gap-3';
const hasSavedSteps = computed(() => steps.rows.value.length > 0);

const save = useSequenceSave(() => props.campaignId, { onSuccess: markSaved });

async function submit(): Promise<boolean> {
  if (problems.value.some(Boolean)) return false;
  return (await save.submit(draft.value, templates.families.value)) !== null;
}

useSettingsReport({ dirty, saved, save: submit, invalid: () => problems.value.some(Boolean) });
</script>

<template>
  <div class="flex flex-col gap-4">
    <StateView :loading="reads.isLoading.value" :error="reads.error.value" @retry="reads.refetch()">
      <p v-if="draft.length === 0" class="text-sm text-muted-foreground">No steps yet. Add the first email.</p>
      <div v-if="draft.length" :class="STEP_GRID" class="px-3 text-xs font-medium text-muted-foreground" aria-hidden="true">
        <span>Step</span>
        <span>Channel</span>
        <span>Timing</span>
        <span>Template</span>
        <span />
      </div>
      <ol class="flex flex-col gap-2">
        <li v-for="(step, index) in draft" :key="index" class="flex flex-col gap-1 rounded-md border border-border p-3" :aria-label="`Step ${index + 1}`">
          <div :class="STEP_GRID" class="text-sm">
            <span class="font-medium">Step {{ index + 1 }}</span>
            <Select v-model="step.channel" :options="channelOptions" :aria-label="`Channel of step ${index + 1}`" />
            <div v-if="index > 0" class="flex items-center gap-2">
              <span class="text-muted-foreground">after</span>
              <Input v-model="step.delay_days" inputmode="numeric" class="w-16" :aria-label="`Days before step ${index + 1}`" />
              <span class="text-muted-foreground">days</span>
            </div>
            <span v-else class="text-muted-foreground">First, drafted by hand</span>
            <Select
              v-if="step.channel === 'email'"
              v-model="step.template_key"
              :options="templateOptions"
              placeholder="Choose a template…"
              :aria-label="`Template of step ${index + 1}`"
            />
            <span v-else class="text-muted-foreground">Creates a call task.</span>
            <RowControls
              :index="index"
              :count="draft.length"
              :name="`step ${index + 1}`"
              @move="(delta) => (draft = moveItem(draft, index, delta))"
              @remove="draft = removeItem(draft, index)"
            />
          </div>
          <span v-if="problems[index]" class="text-xs text-danger">{{ problems[index] }}</span>
        </li>
      </ol>
      <div class="flex gap-2">
        <Button size="sm" @click="draft = [...draft, blankStep('email')]">Add email</Button>
        <Button size="sm" @click="draft = [...draft, blankStep('call')]">Add call</Button>
      </div>
      <ul class="flex flex-col gap-1 text-xs text-muted-foreground">
        <li v-for="warning in warnings" :key="warning">{{ warning }}</li>
        <li>Delays count from the previous sent message. Drafts always use the active version of the chosen template.</li>
        <li v-if="hasSavedSteps">Removing or reordering steps while leads are mid-sequence sends them back to the first step; add new steps at the end instead.</li>
      </ul>
      <SaveBar
        label="Save sequence"
        :pending="save.pending.value"
        :disabled="!dirty || problems.some(Boolean)"
        :allowed="save.allowed.value"
        :saved="saved"
        :error="save.error.value"
        @save="submit"
      />
    </StateView>
  </div>
</template>
