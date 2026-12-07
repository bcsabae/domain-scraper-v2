<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useCampaigns } from '@crm/vue';
import {
  Button,
  CampaignForm,
  EnricherEditor,
  FormField,
  OutcomeReasonsEditor,
  RecordPicker,
  RulesEditor,
  ScrapeProfileEditor,
  SequenceEditor,
  SettingsSection,
  SignalEditor,
  StagesEditor,
  SuppressionList,
  TemplateEditor,
  WebhookEditor,
  WorkspaceSettingsEditor,
} from '@crm/ui';

const tabs = [
  { id: 'campaign', label: 'Campaign setup' },
  { id: 'templates', label: 'Templates' },
  { id: 'do-not-contact', label: 'Do-not-contact' },
  { id: 'profiles', label: 'Scrape profiles' },
  { id: 'signals', label: 'Signals' },
  { id: 'enrichers', label: 'Enrichers' },
  { id: 'webhooks', label: 'Webhooks' },
  { id: 'workspace', label: 'Workspace' },
] as const;
type TabId = (typeof tabs)[number]['id'];

const tab = ref<TabId>('campaign');
const campaigns = useCampaigns();
const campaignId = ref<string | null>(null);
const campaign = computed(() => campaigns.rows.value.find((c) => c.id === campaignId.value) ?? null);
const pipelineId = ref<string | null>(null);
watch(campaign, (row) => (pipelineId.value = row?.pipeline_id ?? null), { immediate: true });
const items = computed(() => campaigns.rows.value.map((c) => ({ id: c.id, label: `${c.name} (${c.status})` })));
</script>

<template>
  <div class="flex flex-col gap-6">
    <nav class="flex flex-wrap gap-2" aria-label="Settings">
      <Button v-for="t in tabs" :key="t.id" size="sm" :variant="tab === t.id ? 'primary' : 'secondary'" @click="tab = t.id">{{ t.label }}</Button>
    </nav>

    <template v-if="tab === 'campaign'">
      <FormField label="Campaign" tag="div" class="max-w-md">
        <RecordPicker v-model="campaignId" label="Campaign" :items="items" new-label="New campaign…" />
      </FormField>
      <SettingsSection :title="campaign ? campaign.name : 'New campaign'" description="Pipeline, sender, scrape profile, send mode and the stages leads move to on their own.">
        <CampaignForm :campaign-id="campaignId" @saved="(id) => (campaignId = id)" />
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
    </template>

    <SettingsSection v-else-if="tab === 'templates'" title="Templates" description="Email texts with placeholders. Every save is a new version.">
      <TemplateEditor :preview-campaign-id="campaignId" />
    </SettingsSection>

    <SettingsSection v-else-if="tab === 'do-not-contact'" title="Do-not-contact" description="Emails, domains and phone numbers nobody may write to. Only the owner lifts a block.">
      <SuppressionList />
    </SettingsSection>

    <SettingsSection v-else-if="tab === 'profiles'" title="Scrape profiles" description="How the worker crawls a website.">
      <ScrapeProfileEditor />
    </SettingsSection>

    <SettingsSection v-else-if="tab === 'signals'" title="Signals" description="Text checks on crawled pages that fill a yes/no field.">
      <SignalEditor />
    </SettingsSection>

    <SettingsSection v-else-if="tab === 'enrichers'" title="Enrichers" description="Registry lookups, AI prompts and Maps search.">
      <EnricherEditor />
    </SettingsSection>

    <SettingsSection v-else-if="tab === 'webhooks'" title="Webhooks" description="Events sent to your automation tool.">
      <WebhookEditor />
    </SettingsSection>

    <SettingsSection v-else title="Workspace settings" description="Recrawl schedule and the website form.">
      <WorkspaceSettingsEditor />
    </SettingsSection>
  </div>
</template>
