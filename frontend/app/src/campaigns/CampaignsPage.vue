<script setup lang="ts">
import { computed } from 'vue';
import { combineReads, useView } from '@crm/vue';
import { StateView } from '@crm/ui';
import NewCampaignLink from './NewCampaignLink.vue';
import DataTable from '../layout/DataTable.vue';
import PageHeader from '../layout/PageHeader.vue';
import CampaignRow from './CampaignRow.vue';
import { FUNNEL_COLUMNS, stagesByPipeline } from './campaignSummary';

const campaigns = useView('campaigns', {
  columns: ['id', 'name', 'status', 'created_at', 'pipeline_id', 'stage_counts', 'enrolled_count', 'crawled_count', 'contacted_count', 'replied_count'],
  filters: [{ column: 'archived_at', op: 'is', value: null }],
  order: [{ column: 'created_at', ascending: false }],
  count: null,
});
const pipelineIds = computed(() => [...new Set(campaigns.rows.value.map((campaign) => campaign.pipeline_id))]);
const stages = useView('stages', () => ({ filters: [{ column: 'pipeline_id', op: 'in', value: pipelineIds.value }], order: [{ column: 'position' }], count: null }), {
  enabled: () => pipelineIds.value.length > 0,
});
const reads = combineReads(campaigns, stages);
const pipelines = computed(() => stagesByPipeline(stages.rows.value));
</script>

<template>
  <PageHeader title="Campaigns" description="Each campaign's funnel and what is waiting for you.">
    <template #actions><NewCampaignLink /></template>
  </PageHeader>
  <StateView
    :loading="reads.isLoading.value"
    :error="reads.error.value"
    :empty="campaigns.rows.value.length === 0"
    @retry="reads.refetch()"
  >
    <template #empty>
      <p>No campaigns yet. Start one, then find companies for it.</p>
      <NewCampaignLink />
    </template>
    <DataTable label="Campaigns">
      <template #head>
        <tr>
          <th>Campaign</th>
          <th>Waiting for you</th>
          <th v-for="column in FUNNEL_COLUMNS" :key="column.heading" data-align="end">{{ column.heading }}</th>
        </tr>
      </template>
      <CampaignRow v-for="campaign in campaigns.rows.value" :key="campaign.id" :campaign="campaign" :stages="pipelines.get(campaign.pipeline_id) ?? []" />
    </DataTable>
  </StateView>
</template>
