<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import {
  campaignToDraft,
  fieldOfServerError,
  fillEmptyChoices,
  newCampaignDraft,
  useCampaign,
  useCampaigns,
  useCampaignHasLeads,
  useCampaignSave,
  useDraft,
  usePipelineStages,
  usePipelines,
  useSavedNotice,
  useScrapeProfiles,
  useSenderIdentities,
  useSettingsReport,
  validateCampaign,
  withoutUnknownStages,
  type CampaignErrors,
  type StageSetting,
} from '@crm/vue';
import Button from '../../primitives/Button.vue';
import Input from '../../primitives/Input.vue';
import StateView from '../../parts/StateView.vue';
import FormField from '../../parts/FormField.vue';
import SaveBar from '../../parts/SaveBar.vue';
import Select from '../../primitives/Select.vue';
import SenderIdentityPicker from '../pickers/SenderIdentityPicker.vue';
import { CAMPAIGN_PROBLEMS, CAMPAIGN_STATUS_LABELS } from '../settingsText';

const props = withDefaults(defineProps<{ campaignId?: string | null; quickCreate?: boolean }>(), { campaignId: null, quickCreate: false });
const emit = defineEmits<{ saved: [id: string] }>();

const isNew = computed(() => !props.campaignId);
const campaign = useCampaign(() => props.campaignId);
const original = computed(() => (isNew.value ? null : campaign.row.value));
const pipelines = usePipelines('outreach');
const senders = useSenderIdentities();
const campaigns = useCampaigns();
const startingDraft = computed(() =>
  isNew.value
    ? newCampaignDraft(
        campaigns.rows.value,
        pipelines.rows.value.map((p) => p.id),
        senders.rows.value.map((s) => s.id),
      )
    : campaignToDraft(original.value),
);
const { draft, dirty } = useDraft(startingDraft, (start) => ({ ...start }), {
  identity: () => props.campaignId ?? null,
  rebase: (current, previous, next) => (isNew.value ? fillEmptyChoices(current, previous, next) : JSON.stringify(current) === JSON.stringify(previous) ? next : current),
});
const { saved, markSaved } = useSavedNotice(dirty);

const stages = usePipelineStages(() => draft.value.pipeline_id || null);
const profiles = useScrapeProfiles();

const pipelineOptions = computed(() => pipelines.rows.value.map((p) => ({ value: p.id, label: p.name })));
const leads = useCampaignHasLeads(() => props.campaignId);
const pipelineLocked = computed(() => !isNew.value && leads.hasLeads.value);
const pipelineStages = computed(() => stages.stages.value.filter((s) => s.key && s.pipeline_id === draft.value.pipeline_id));
const stagesReady = computed(() => !!draft.value.pipeline_id && !stages.isFetching.value);
const stageOptions = computed(() => pipelineStages.value.map((s) => ({ value: s.key as string, label: s.label })));

watch([() => draft.value.pipeline_id, stagesReady], () => {
  if (!stagesReady.value || draft.value.pipeline_id === (original.value?.pipeline_id ?? '')) return;
  const next = withoutUnknownStages(draft.value, pipelineStages.value.map((s) => s.key as string));
  if (next !== draft.value) draft.value = next;
});
const profileOptions = computed(() => profiles.rows.value.map((p) => ({ value: p.id, label: p.is_default ? `${p.name} (workspace default)` : p.name })));
const sendModes = [
  { value: 'draft_only', label: 'Draft only: approving creates a Gmail draft, follow-ups wait for review' },
  { value: 'scheduled', label: 'Scheduled: approving schedules the send, follow-ups go out by themselves' },
];
const statuses = Object.entries(CAMPAIGN_STATUS_LABELS).map(([value, label]) => ({ value, label }));
const stageSettings: readonly { key: StageSetting; label: string; hint: string }[] = [
  { key: 'stage_on_sent', label: 'Stage when an email is sent', hint: 'Leads only ever move forward, never out of a won or lost stage.' },
  { key: 'stage_on_reply', label: 'Stage when the lead replies', hint: 'Set when a reply from the lead is matched.' },
  { key: 'stage_on_deal', label: 'Stage when a deal is created', hint: 'Set when a deal is created from the lead.' },
];

const action = useCampaignSave(() => props.campaignId);
const serverField = computed(() => fieldOfServerError(action.error.value, draft.value));

const attempted = ref(false);
const errors = computed<CampaignErrors>(() => validateCampaign(draft.value));
const ownProblem = (field: keyof CampaignErrors) => {
  const problem = attempted.value ? errors.value[field] : undefined;
  return problem ? CAMPAIGN_PROBLEMS[problem] : null;
};
const shown = (field: keyof CampaignErrors) => ownProblem(field) ?? (serverField.value === field ? (action.error.value?.userMessage ?? null) : null);

async function save(): Promise<boolean> {
  attempted.value = true;
  if (Object.keys(errors.value).length) return false;
  let id: string;
  try {
    id = await action.save(draft.value, original.value);
  } catch {
    return false;
  }
  markSaved();
  emit('saved', id);
  return true;
}

const senderSummary = computed(() => {
  const sender = senders.rows.value.find((s) => s.id === draft.value.sender_identity_id);
  return sender ? (sender.display_name ?? sender.email) : 'No sender';
});
const nameField = ref<{ $el: HTMLElement } | null>(null);
onMounted(() => {
  if (isNew.value) nameField.value?.$el.querySelector('input')?.focus();
});
const DEFAULT_FIELDS: readonly (keyof CampaignErrors)[] = ['pipeline_id', 'sender_identity_id', 'scrape_profile_id', 'default_send_mode', 'send_delay_minutes', 'stage_on_sent', 'stage_on_reply', 'stage_on_deal'];
const defaultsOpen = ref(false);
const defaultsShown = computed(() => !(isNew.value && props.quickCreate) || defaultsOpen.value || DEFAULT_FIELDS.some((field) => !!shown(field)));
const defaultsSummary = computed(() =>
  [
    pipelineOptions.value.find((o) => o.value === draft.value.pipeline_id)?.label ?? 'No pipeline',
    senderSummary.value,
    sendModes.find((m) => m.value === draft.value.default_send_mode)?.label.split(':')[0] ?? '',
  ].join(' · '),
);

useSettingsReport({ dirty, saved, save, invalid: () => Object.keys(errors.value).length > 0 });
</script>

<template>
  <StateView v-if="!isNew" :loading="campaign.isLoading.value" :error="campaign.error.value" @retry="campaign.refetch()" />
  <form v-if="isNew || campaign.row.value" class="flex flex-col gap-4" novalidate @submit.prevent="save">
    <FormField ref="nameField" label="Name" :error="shown('name')">
      <Input v-model="draft.name" :invalid="!!shown('name')" />
    </FormField>
    <div v-if="!defaultsShown" class="flex flex-wrap items-center gap-3 text-sm">
      <span class="text-muted-foreground">{{ defaultsSummary }}</span>
      <Button size="sm" variant="secondary" @click="defaultsOpen = true">Change defaults</Button>
    </div>
    <template v-if="defaultsShown">
      <div class="grid grid-cols-2 gap-4">
        <FormField
          label="Pipeline"
          :error="shown('pipeline_id')"
          :hint="
            isNew
              ? 'An outreach pipeline. Its stages are where the leads move.'
              : pipelineLocked
                ? 'This campaign has leads, so its pipeline cannot change.'
                : 'Switching works only while the campaign has no leads and no rules.'
          "
        >
          <Select v-model="draft.pipeline_id" :options="pipelineOptions" placeholder="Choose a pipeline…" :disabled="pipelineLocked" :invalid="!!shown('pipeline_id')" />
        </FormField>
        <FormField label="Sender" :error="shown('sender_identity_id')" tag="div">
          <SenderIdentityPicker v-model="draft.sender_identity_id" aria-label="Sender" :invalid="!!shown('sender_identity_id')" />
        </FormField>
        <FormField label="Scrape profile" :error="shown('scrape_profile_id')" hint="Used for the crawls this campaign starts.">
          <Select v-model="draft.scrape_profile_id" :options="profileOptions" placeholder="Workspace default" />
        </FormField>
        <FormField v-if="!isNew" label="Status" :error="shown('status')">
          <Select v-model="draft.status" :options="statuses" />
        </FormField>
      </div>
      <FormField label="Send mode" :error="shown('default_send_mode')" tag="div">
        <div class="flex flex-col gap-1" role="radiogroup" aria-label="Send mode">
          <label v-for="mode in sendModes" :key="mode.value" class="flex items-center gap-2">
            <input v-model="draft.default_send_mode" type="radio" name="default_send_mode" :value="mode.value" />
            <span>{{ mode.label }}</span>
          </label>
        </div>
      </FormField>
      <FormField
        v-if="draft.default_send_mode === 'scheduled'"
        label="Send delay in minutes"
        optional
        :error="shown('send_delay_minutes')"
        hint="Time between approval and sending, to allow unscheduling. Empty means 0."
      >
        <Input v-model="draft.send_delay_minutes" inputmode="numeric" :invalid="!!shown('send_delay_minutes')" />
      </FormField>
      <div class="grid grid-cols-3 gap-4">
        <FormField v-for="setting in stageSettings" :key="setting.key" :label="setting.label" optional :hint="setting.hint" :error="shown(setting.key)">
          <Select
            v-model="draft[setting.key]"
            :options="stageOptions"
            :placeholder="draft.pipeline_id ? 'Do not move' : 'Choose a pipeline first'"
            :disabled="!draft.pipeline_id"
            :invalid="!!shown(setting.key)"
          />
        </FormField>
      </div>
      <p class="text-xs text-muted-foreground">Templates and follow-up timing are set in the campaign's sequence.</p>
    </template>
    <SaveBar
      :label="isNew ? 'Create campaign' : 'Save campaign'"
      :pending="action.pending.value"
      :disabled="!isNew && !dirty"
      :allowed="action.allowed.value"
      :saved="saved"
      :error="serverField ? null : action.error.value"
      @save="save"
    />
  </form>
</template>
