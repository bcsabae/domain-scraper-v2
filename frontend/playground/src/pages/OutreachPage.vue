<script setup lang="ts">
import { ref, watch } from 'vue';
import { useView } from '@crm/vue';
import { DealBoard, MapsSearchForm, MessageReview } from '@crm/ui';

const LOST_REASONS = ['Budget', 'Timing', 'Chose someone else', 'No answer'];

const campaigns = useView('campaigns', { columns: ['id', 'name'], filters: [{ column: 'archived_at', op: 'is', value: null }], order: [{ column: 'created_at', ascending: false }], count: null });
const campaignId = ref<string | null>(null);
watch(campaigns.rows, (rows) => {
  if (!rows.some((c) => c.id === campaignId.value)) campaignId.value = rows[0]?.id ?? null;
});

const pipelines = useView('pipelines', { columns: ['id', 'name'], filters: [{ column: 'kind', op: 'eq', value: 'sales' }], order: [{ column: 'created_at' }], count: null });
const pipelineId = ref<string | null>(null);
watch(pipelines.rows, (rows) => {
  if (!rows.some((p) => p.id === pipelineId.value)) pipelineId.value = rows[0]?.id ?? null;
});
</script>

<template>
  <div class="flex flex-col gap-8">
    <section class="flex items-center gap-3">
      <h2 class="text-lg font-semibold">Outreach</h2>
      <select v-model="campaignId" aria-label="Campaign" class="h-8 rounded-md border border-border bg-surface px-2 text-sm">
        <option v-for="c in campaigns.rows.value" :key="c.id" :value="c.id">{{ c.name }}</option>
      </select>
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
        <select v-model="pipelineId" aria-label="Pipeline" class="h-8 rounded-md border border-border bg-surface px-2 text-sm">
          <option v-for="p in pipelines.rows.value" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
      </div>
      <DealBoard :pipeline-id="pipelineId" :lost-reasons="LOST_REASONS" />
    </section>
  </div>
</template>
