<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter, type LocationQueryRaw } from 'vue-router';
import { useCampaigns, useGuardedChoice, useSettingsScope, useUnsavedGuard } from '@crm/vue';
import {
  CampaignForm,
  EnricherEditor,
  FormField,
  OutcomeReasonsEditor,
  RecordPicker,
  RulesEditor,
  ScrapeProfileEditor,
  SequenceEditor,
  SettingsSection,
  SettingsUnsavedDialog,
  SignalEditor,
  StagesEditor,
  SuppressionList,
  Tabs,
  TemplateEditor,
  WebhookEditor,
  WorkspaceSettingsEditor,
} from '@crm/ui';

const tabs = [
  { key: 'campaign', label: 'Campaign setup' },
  { key: 'templates', label: 'Templates' },
  { key: 'do-not-contact', label: 'Do-not-contact' },
  { key: 'profiles', label: 'Scrape profiles' },
  { key: 'signals', label: 'Signals' },
  { key: 'enrichers', label: 'Enrichers' },
  { key: 'webhooks', label: 'Webhooks' },
  { key: 'workspace', label: 'Workspace' },
] as const;
type TabId = (typeof tabs)[number]['key'];

const route = useRoute();
const router = useRouter();
const queryText = (name: string) => {
  const value = route.query[name];
  return typeof value === 'string' && value ? value : null;
};
const setQuery = (patch: LocationQueryRaw) => router.replace({ query: { ...route.query, ...patch } });

const settings = useSettingsScope();
const unsaved = useUnsavedGuard(settings);

const currentTab = computed<TabId>(() => tabs.find((t) => t.key === queryText('tab'))?.key ?? 'campaign');
const tab = useGuardedChoice(currentTab, (next: TabId) => setQuery({ tab: next }), unsaved.guard);

const campaignId = computed(() => queryText('campaign'));
const campaignChoice = useGuardedChoice(campaignId, (next: string | null) => setQuery({ campaign: next ?? undefined }), unsaved.guard);

const campaigns = useCampaigns();
const campaign = computed(() => campaigns.rows.value.find((c) => c.id === campaignId.value) ?? null);
const pipelineId = ref<string | null>(null);
watch(campaign, (row) => (pipelineId.value = row?.pipeline_id ?? null), { immediate: true });
const items = computed(() => campaigns.rows.value.map((c) => ({ id: c.id, label: `${c.name} (${c.status})` })));

function cancelSwitch() {
  unsaved.cancel();
  tab.release();
  campaignChoice.release();
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <Tabs v-model="tab.value.value" :tabs="tabs" label="Settings" />

    <template v-if="currentTab === 'campaign'">
      <FormField label="Campaign" tag="div" class="max-w-md">
        <RecordPicker v-model="campaignChoice.value.value" label="Campaign" :items="items" new-label="New campaign…" />
      </FormField>
      <div :key="campaignId ?? 'new'" class="flex flex-col gap-6">
        <SettingsSection :title="campaign ? campaign.name : 'New campaign'" description="Pipeline, sender, scrape profile, send mode and the stages leads move to on their own.">
          <CampaignForm :campaign-id="campaignId" @saved="(id) => setQuery({ campaign: id })" />
        </SettingsSection>
        <template v-if="campaignId">
          <SettingsSection title="Stages" description="The pipeline's stages in order. Automatic stages are re-sorted by the rules.">
            <StagesEditor v-model:pipeline-id="pipelineId" />
          </SettingsSection>
          <SettingsSection title="Outcome reasons" description="The question and choices shown when a lead moves into a stage, such as Disqualified.">
            <OutcomeReasonsEditor :campaign-id="campaignId" />
          </SettingsSection>
          <SettingsSection title="Qualification rules" description="Sort new leads into stages from crawl, registry and AI data.">
            <RulesEditor :campaign-id="campaignId" />
          </SettingsSection>
          <SettingsSection title="Sequence" description="Emails and call tasks, with the days between them.">
            <SequenceEditor :campaign-id="campaignId" />
          </SettingsSection>
        </template>
      </div>
    </template>

    <SettingsSection v-else-if="currentTab === 'templates'" title="Templates" description="Email texts with placeholders. Every save is a new version.">
      <TemplateEditor :preview-campaign-id="campaignId" />
    </SettingsSection>

    <SettingsSection v-else-if="currentTab === 'do-not-contact'" title="Do-not-contact" description="Emails, domains and phone numbers nobody may write to. Only the owner lifts a block.">
      <SuppressionList />
    </SettingsSection>

    <SettingsSection v-else-if="currentTab === 'profiles'" title="Scrape profiles" description="How the worker crawls a website.">
      <ScrapeProfileEditor />
    </SettingsSection>

    <SettingsSection v-else-if="currentTab === 'signals'" title="Signals" description="Text checks on crawled pages that fill a yes/no field.">
      <SignalEditor />
    </SettingsSection>

    <SettingsSection v-else-if="currentTab === 'enrichers'" title="Enrichers" description="Registry lookups, AI prompts and Maps search.">
      <EnricherEditor />
    </SettingsSection>

    <SettingsSection v-else-if="currentTab === 'webhooks'" title="Webhooks" description="Events sent to your automation tool.">
      <WebhookEditor />
    </SettingsSection>

    <SettingsSection v-else title="Workspace settings" description="Recrawl schedule and the website form.">
      <WorkspaceSettingsEditor />
    </SettingsSection>

    <SettingsUnsavedDialog
      :open="unsaved.open.value"
      :saving="unsaved.saving.value"
      :sections="settings.dirtyLabels.value"
      :blocked="settings.invalid.value"
      @save="unsaved.saveAndContinue()"
      @discard="unsaved.discardAndContinue()"
      @cancel="cancelSwitch"
    />
  </div>
</template>
