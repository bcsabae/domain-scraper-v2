<script setup lang="ts">
import { computed } from 'vue';
import { providePageSave, useCampaign, useCampaigns, useSettingsScope } from '@crm/vue';
import { CampaignForm, OutcomeReasonsEditor, RulesEditor, SequenceEditor, SettingsSection, StagesEditor } from '@crm/ui';
import UnsavedChanges from '../../layout/UnsavedChanges.vue';
import { useLeaveGuard } from '../../layout/useLeaveGuard';

const props = defineProps<{ campaignId: string }>();

const campaign = useCampaign(() => props.campaignId);
const pipelineId = computed(() => campaign.row.value?.pipeline_id ?? null);
const campaigns = useCampaigns();
const sharedWith = computed(() => campaigns.rows.value.filter((c) => c.pipeline_id === pipelineId.value && !c.archived_at).length);

const settings = useSettingsScope();
providePageSave();
const guard = useLeaveGuard(settings);
</script>

<template>
  <div class="flex max-w-4xl flex-col gap-6">
    <SettingsSection title="Campaign" description="Name, status, pipeline, sender, scrape profile, what Approve does, and the stages leads move to by themselves.">
      <CampaignForm :campaign-id="campaignId" />
    </SettingsSection>
    <SettingsSection title="Qualification rules" description="Sort new leads into Strong, Needs check or Dead from crawl, registry and AI data. The first rule that matches wins.">
      <RulesEditor :campaign-id="campaignId" />
    </SettingsSection>
    <SettingsSection title="Outcome reasons" description="The question and choices shown when a lead moves into a stage, such as Disqualified.">
      <OutcomeReasonsEditor :campaign-id="campaignId" />
    </SettingsSection>
    <SettingsSection title="Sequence" description="The first email and the follow-ups, with the days between them.">
      <SequenceEditor :campaign-id="campaignId" />
    </SettingsSection>
    <SettingsSection v-if="pipelineId" title="Stages" description="This campaign's pipeline stages in order.">
      <p v-if="sharedWith > 1" class="rounded-md bg-warning/18 px-3 py-2 text-sm" role="note">
        This pipeline is shared by {{ sharedWith }} campaigns. Renaming, adding or removing a stage changes all of them.
      </p>
      <StagesEditor :pipeline-id="pipelineId" fixed />
    </SettingsSection>
    <UnsavedChanges :guard="guard" bar />
  </div>
</template>
