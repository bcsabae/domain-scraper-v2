<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { isInProgressStage, isTriageStage, selectStages, useCampaignStages, useView, type BoardRow } from '@crm/vue';
import { LeadTable, OutcomeActions, StageBadge, StagePicker, StageTabs, StateView, type OutcomeSpec } from '@crm/ui';

const campaigns = useView('campaigns', {
  columns: ['id', 'name'],
  filters: [{ column: 'archived_at', op: 'is', value: null }],
  order: [{ column: 'created_at', ascending: false }],
  count: null,
});
const campaignId = ref<string | null>(null);
watch(campaigns.rows, (rows) => {
  if (!rows.some((c) => c.id === campaignId.value)) campaignId.value = rows[0]?.id ?? null;
});

const stages = useCampaignStages(campaignId);
const triageStages = computed(() => selectStages(stages.stages.value, isTriageStage));
const triageTab = ref<string | null>(null);
const triageFilter = computed(() => (triageTab.value ? { keys: [triageTab.value] } : isTriageStage));

const triageColumns = ref<readonly string[]>(['company_name', 'domain', 'stage', 'crawl', 'enrichments', 'outcome_reason']);
const progressColumns = ref<readonly string[]>(['company_name', 'contact', 'stage', 'next_action_at', 'updated_at', 'move']);
const progressSort = ref('next_action_at');

const outcomes: OutcomeSpec[] = [
  { stageKey: 'qualified', label: 'Qualify', variant: 'primary' },
  { stageKey: 'disqualified', label: 'Disqualify', variant: 'danger', reason: { title: 'Why disqualify?', required: true, choices: ['Too small', 'Not a fit', 'Already a customer'] } },
  { stageKey: 'alternative_services', label: 'Alternative services', reason: { title: 'What do they need instead?', label: 'Need' } },
];

const stageReasons = Object.fromEntries(outcomes.flatMap((outcome) => (outcome.reason ? [[outcome.stageKey, outcome.reason]] : [])));

const picked = ref<BoardRow | null>(null);
</script>

<template>
  <div class="flex flex-col gap-8">
    <section class="flex items-center gap-3">
      <h2 class="text-lg font-semibold">Leads</h2>
      <StateView :loading="campaigns.isLoading.value" :error="campaigns.error.value" :empty="campaigns.rows.value.length === 0" empty-text="No campaign yet. Create one to see its leads.">
        <select v-model="campaignId" aria-label="Campaign" class="h-8 rounded-md border border-border bg-surface px-2 text-sm">
          <option v-for="c in campaigns.rows.value" :key="c.id" :value="c.id">{{ c.name }}</option>
        </select>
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
          :stage-reasons="stageReasons"
          :page-size="10"
          empty-text="Nothing to triage."
          @row-click="picked = $event"
        />
      </section>

      <section v-if="picked" class="flex items-center justify-between gap-4 rounded-md border border-border bg-surface p-4">
        <div class="flex items-center gap-3">
          <span class="font-medium">{{ picked.company_name }}</span>
          <StageBadge :label="picked.stage_label" :kind="picked.stage_kind" :automatic="picked.stage_is_automatic" />
          <StagePicker :enrollment-id="picked.id" :stages="stages.stages.value" :current-key="picked.stage_key" @moved="picked = null" />
        </div>
        <OutcomeActions :enrollment-id="picked.id" :outcomes="outcomes" :current-stage-key="picked.stage_key" size="sm" @done="picked = null" />
      </section>

      <section class="flex flex-col gap-3">
        <h3 class="font-medium">In progress</h3>
        <LeadTable
          v-model:columns="progressColumns"
          v-model:sort="progressSort"
          :campaign-id="campaignId"
          :stage-filter="isInProgressStage"
          :extra-columns="[{ id: 'move', label: 'Move' }]"
          :bulk-actions="['move']"
          :page-size="10"
          empty-text="No leads in progress."
        >
          <template #cell-move="{ row }">
            <span @click.stop><StagePicker :enrollment-id="row.id" :stages="stages.stages.value" :current-key="row.stage_key" /></span>
          </template>
        </LeadTable>
      </section>
    </template>
  </div>
</template>
