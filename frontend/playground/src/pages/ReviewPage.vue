<script setup lang="ts">
import { computed, ref } from 'vue';
import { isTriageStage, selectStages, useCampaignStages, useReviewSession, useView } from '@crm/vue';
import {
  ActionError,
  Button,
  CompanyData,
  CompanyTimeline,
  ContactList,
  ContactPicker,
  DecisionCard,
  DraftMessageButton,
  ScreenshotPane,
  Select,
  StageReasonDialog,
  StateView,
  TruncatedNotice,
  UnsavedChangesDialog,
} from '@crm/ui';
import { OUTCOME_BUTTONS, REVIEW_OUTCOMES } from '../outcomes';
import { useCampaignChoice } from '../useCampaignChoice';

const DECISION_FIELDS = ['brand_name', 'legal_name', 'tax_no', 'reg_no', 'greeting_name', 'ceo_name', 'revenue', 'employees', 'webshop_engine', 'has_webshop'];
const NOISE_DOMAINS = ['example.com', 'sentry.io', 'wixpress.com'];
const NOISE_PATTERNS = [/^(noreply|no-reply|privacy|abuse|webmaster)@/i];

const { campaignId, options: campaignOptions, chosen } = useCampaignChoice();
const pipeline = useCampaignStages(campaignId);
const stageOptions = computed(() => selectStages(pipeline.stages.value, isTriageStage).flatMap((s) => (s.key ? [{ value: s.key, label: s.label }] : [])));

const stageFilter = ref('');
const card = ref<InstanceType<typeof DecisionCard> | null>(null);
const review = useReviewSession({
  campaignId,
  outcomes: REVIEW_OUTCOMES,
  filters: () => (stageFilter.value ? [{ column: 'stage_key', op: 'eq', value: stageFilter.value }] : []),
  unsaved: {
    hasChanges: () => card.value?.isDirty ?? false,
    save: () => card.value?.submit() ?? Promise.resolve(true),
    discard: () => card.value?.reset(),
  },
});
const { cursor, lead, stageMove, unsaved, actions } = review;
const companyId = computed(() => lead.value?.company_id ?? null);

const registry = useView('enrichers', { columns: ['id', 'name'], filters: [{ column: 'kind', op: 'eq', value: 'registry' }], count: null });
const registryId = computed(() => registry.rows.value[0]?.id ?? null);
</script>

<template>
  <div class="flex flex-col gap-6">
    <section class="flex flex-wrap items-center gap-3">
      <h2 class="text-lg font-semibold">Lead review</h2>
      <Select v-model="chosen" :options="campaignOptions" size="sm" class="w-auto" aria-label="Campaign" />
      <Select v-model="stageFilter" :options="stageOptions" placeholder="All stages" size="sm" class="w-auto" aria-label="Stage" />
      <span class="text-sm text-muted-foreground">
        {{ cursor.count.value ? `${cursor.index.value + 1} of ${cursor.count.value}` : '' }} · keys: Q qualify, D disqualify, A alternative, N next, P previous
      </span>
    </section>
    <TruncatedNotice v-if="cursor.truncated.value" :shown="cursor.count.value" :total="cursor.total.value" noun="leads" />

    <StateView :loading="cursor.isLoading.value" :error="cursor.error.value" :empty="!lead" empty-text="No leads in this campaign." @retry="cursor.refetch()">
      <div v-if="lead" class="flex flex-col gap-6">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-semibold">{{ lead.company_name }}</span>
          <span class="text-sm text-muted-foreground">{{ lead.stage_label }}</span>
          <span class="flex-1" />
          <Button size="sm" :disabled="!cursor.hasPrevious.value" @click="actions.previous?.()">Previous</Button>
          <Button size="sm" :disabled="!cursor.hasNext.value" @click="actions.next?.()">Next</Button>
          <Button size="sm" variant="primary" :pending="stageMove.pending.value && !stageMove.asking.value" @click="actions.qualify?.()">Qualify (Q)</Button>
          <Button size="sm" variant="danger" @click="actions.disqualify?.()">Disqualify (D)</Button>
          <Button size="sm" @click="actions.alternative?.()">Alternative services (A)</Button>
          <DraftMessageButton :enrollment-id="lead.id" />
        </div>
        <ActionError v-if="!stageMove.asking.value" :error="stageMove.error.value" variant="block" />
        <div class="grid grid-cols-[3fr_2fr] gap-6">
          <ScreenshotPane :company-id="companyId" />
          <div class="flex flex-col gap-4">
            <DecisionCard ref="card" :company-id="companyId" :field-keys="DECISION_FIELDS" :enricher-id="registryId" />
            <ContactPicker :company-id="companyId" :noise-domains="NOISE_DOMAINS" :noise-patterns="NOISE_PATTERNS" />
          </div>
        </div>
        <h2 class="text-lg font-semibold">Company pieces</h2>
        <div class="grid grid-cols-2 gap-6">
          <div class="flex flex-col gap-6">
            <CompanyData :company-id="companyId" />
            <ContactList :company-id="companyId" />
          </div>
          <CompanyTimeline :id="companyId" />
        </div>
      </div>
    </StateView>
    <UnsavedChangesDialog
      :open="unsaved.open.value"
      :saving="unsaved.saving.value"
      @save="unsaved.saveAndContinue()"
      @discard="unsaved.discardAndContinue()"
      @cancel="unsaved.cancel()"
    />
    <StageReasonDialog :move="stageMove" :stages="OUTCOME_BUTTONS.map((o) => ({ key: o.stageKey, label: o.label }))" />
  </div>
</template>
