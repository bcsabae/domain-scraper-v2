<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useView } from '@crm/vue';
import { DealBoard, MapsSearchForm, MessageReview, Select } from '@crm/ui';
import { useCampaignChoice } from '../useCampaignChoice';

const LOST_REASONS = ['Budget', 'Timing', 'Chose someone else', 'No answer'];

const { campaignId, options: campaignOptions, chosen } = useCampaignChoice();

const pipelines = useView('pipelines', { columns: ['id', 'name'], filters: [{ column: 'kind', op: 'eq', value: 'sales' }], order: [{ column: 'created_at' }], count: null });
const pipelineId = ref<string | null>(null);
watch(pipelines.rows, (rows) => {
  if (!rows.some((p) => p.id === pipelineId.value)) pipelineId.value = rows[0]?.id ?? null;
});
const pipelineOptions = computed(() => pipelines.rows.value.map((p) => ({ value: p.id, label: p.name })));
const chosenPipeline = computed({ get: () => pipelineId.value ?? '', set: (id: string) => (pipelineId.value = id || null) });
</script>

<template>
  <div class="flex flex-col gap-8">
    <section class="flex items-center gap-3">
      <h2 class="text-lg font-semibold">Outreach</h2>
      <Select v-model="chosen" :options="campaignOptions" size="sm" class="w-auto" aria-label="Campaign" />
    </section>
    <section class="flex flex-col gap-3">
      <h3 class="font-semibold">Maps search</h3>
      <MapsSearchForm :campaign-id="campaignId" />
    </section>
    <section class="flex flex-col gap-3">
      <h3 class="font-semibold">Message review</h3>
      <MessageReview :campaign-id="campaignId" />
    </section>
    <section class="flex flex-col gap-3">
      <div class="flex items-center gap-3">
        <h3 class="font-semibold">Deal board</h3>
        <Select v-model="chosenPipeline" :options="pipelineOptions" size="sm" class="w-auto" aria-label="Pipeline" />
      </div>
      <DealBoard :pipeline-id="pipelineId" :lost-reasons="LOST_REASONS" />
    </section>
  </div>
</template>
