<script setup lang="ts">
import { computed, ref } from 'vue';
import { isInProgressStage, isTriageStage, selectStages, useCampaignStages, type BoardRow, type StageMatch } from '@crm/vue';
import { LeadTable, OutcomeActions, Select, StageBadge, StagePicker, StageTabs, StateView } from '@crm/ui';
import { OUTCOME_BUTTONS } from '../outcomes';
import { useCampaignChoice } from '../useCampaignChoice';

const CLOSED: StageMatch = { kinds: ['won', 'lost'], automatic: false };

const { campaigns, campaignId, options, chosen } = useCampaignChoice();

const stages = useCampaignStages(campaignId);
const triageStages = computed(() => selectStages(stages.stages.value, isTriageStage));
const triageTab = ref<string | null>(null);
const triageFilter = computed(() => (triageTab.value ? { keys: [triageTab.value] } : isTriageStage));

const closedStages = computed(() => selectStages(stages.stages.value, CLOSED));
const closedTab = ref<string | null>(null);
const closedFilter = computed<StageMatch>(() => (closedTab.value ? { keys: [closedTab.value] } : CLOSED));

const triageColumns = ref<readonly string[]>(['company_name', 'domain', 'stage', 'crawl', 'enrichments', 'outcome_reason']);
const progressColumns = ref<readonly string[]>(['company_name', 'contact', 'stage_move', 'next_action_at', 'updated_at']);
const progressSort = ref('next_action_at');
const closedColumns = ref<readonly string[]>(['company_name', 'domain', 'stage', 'outcome_reason', 'updated_at']);
const closedSort = ref('updated_at.desc');

const picked = ref<BoardRow | null>(null);
</script>

<template>
  <div class="flex flex-col gap-8">
    <section class="flex items-center gap-3">
      <h2 class="text-lg font-semibold">Leads</h2>
      <StateView :loading="campaigns.isLoading.value" :error="campaigns.error.value" :empty="campaigns.rows.value.length === 0" empty-text="No campaign yet. Create one to see its leads.">
        <Select v-model="chosen" :options="options" size="sm" class="w-auto" aria-label="Campaign" />
      </StateView>
    </section>

    <template v-if="campaignId">
      <section class="flex flex-col gap-3">
        <h3 class="font-medium">Triage</h3>
        <StageTabs v-model="triageTab" :stages="triageStages" :counts="stages.counts.value" />
        <LeadTable
          v-model:columns="triageColumns"
          :campaign-id="campaignId"
          :stage-filter="triageFilter"
          table-id="triage"
          :page-size="10"
          empty-text="Nothing to triage."
          @row-click="picked = $event"
        />
      </section>

      <section v-if="picked" class="flex items-center justify-between gap-4 rounded-md border border-border bg-surface p-4">
        <div class="flex items-center gap-3">
          <span class="font-medium">{{ picked.company_name }}</span>
          <StageBadge :label="picked.stage_label" :kind="picked.stage_kind" :automatic="picked.stage_is_automatic" />
          <StagePicker
            :campaign-id="campaignId"
            :enrollment-id="picked.id"
            :stages="stages.stages.value"
            :current-key="picked.stage_key"
            :current-reason="picked.outcome_reason"
            :lead-name="picked.company_name"
            @moved="picked = null"
          />
        </div>
        <OutcomeActions :campaign-id="campaignId" :enrollment-id="picked.id" :outcomes="OUTCOME_BUTTONS" :current-stage-key="picked.stage_key" size="sm" @done="picked = null" />
      </section>

      <section class="flex flex-col gap-3">
        <h3 class="font-medium">In progress</h3>
        <LeadTable
          v-model:columns="progressColumns"
          v-model:sort="progressSort"
          :campaign-id="campaignId"
          :stage-filter="isInProgressStage"
          :bulk-actions="['move']"
          table-id="in_progress"
          :page-size="10"
          empty-text="No leads in progress."
        />
      </section>

      <section class="flex flex-col gap-3">
        <h3 class="font-medium">Closed</h3>
        <StageTabs v-model="closedTab" :stages="closedStages" :counts="stages.counts.value" />
        <LeadTable
          v-model:columns="closedColumns"
          v-model:sort="closedSort"
          :campaign-id="campaignId"
          :stage-filter="closedFilter"
          :bulk-actions="['move']"
          table-id="closed"
          :page-size="10"
          empty-text="No closed leads yet."
        />
      </section>
    </template>
  </div>
</template>
