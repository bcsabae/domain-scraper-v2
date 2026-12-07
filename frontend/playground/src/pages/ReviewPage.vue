<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useAction, useLeadCursor, useReviewShortcuts, useView, type SiteLinkRule } from '@crm/vue';
import {
  Button,
  CompanyData,
  CompanyTimeline,
  ContactList,
  ContactPicker,
  DecisionCard,
  DraftMessageButton,
  ReasonDialog,
  ScreenshotPane,
  StateView,
} from '@crm/ui';

const OUTCOME_STAGES = { qualify: 'qualified', disqualify: 'disqualified', alternative: 'alternative_services' } as const;
const DECISION_FIELDS = ['brand_name', 'legal_name', 'tax_no', 'reg_no', 'greeting_name', 'ceo_name', 'revenue', 'employees', 'webshop_engine', 'has_webshop'];
const DISQUALIFY_REASONS = ['No own shop', 'Too small', 'Not our sector'];
const NOISE_DOMAINS = ['example.com', 'sentry.io', 'wixpress.com'];
const NOISE_PATTERNS = [/^(noreply|no-reply|privacy|abuse|webmaster)@/i];
const LINK_RULES: readonly SiteLinkRule[] = [
  { label: 'Contact', pattern: /contact|kontakt|kapcsolat/i },
  { label: 'Imprint', pattern: /imprint|impressum|impresszum/i },
  { label: 'Terms', pattern: /terms|aszf|agb/i },
];

const campaigns = useView('campaigns', { columns: ['id', 'name'], filters: [{ column: 'archived_at', op: 'is', value: null }], order: [{ column: 'created_at', ascending: false }], count: null });
const campaignId = ref<string | null>(null);
watch(campaigns.rows, (rows) => {
  if (!rows.some((c) => c.id === campaignId.value)) campaignId.value = rows[0]?.id ?? null;
});

const stageFilter = ref('');
const cursor = useLeadCursor({
  campaignId,
  filters: () => (stageFilter.value ? [{ column: 'stage_key', op: 'eq', value: stageFilter.value }] : []),
});
const lead = computed(() => cursor.current.value);
const companyId = computed(() => lead.value?.company_id ?? null);

const registry = useView('enrichers', { columns: ['id', 'name'], filters: [{ column: 'kind', op: 'eq', value: 'registry' }], count: null });
const registryId = computed(() => registry.rows.value[0]?.id ?? null);

const move = useAction('move_stage');
const reasonOpen = ref(false);

async function decide(stageKey: string, reason?: string) {
  const current = lead.value;
  if (!current || move.pending.value) return;
  try {
    await move.run({ p_enrollment_id: current.id, p_stage_key: stageKey, ...(reason ? { p_reason: reason } : {}) });
    reasonOpen.value = false;
    cursor.afterOutcome(current.id);
  } catch {
    return;
  }
}

useReviewShortcuts(
  () => ({
    qualify: () => void decide(OUTCOME_STAGES.qualify),
    disqualify: () => {
      if (lead.value) reasonOpen.value = true;
    },
    alternative: () => void decide(OUTCOME_STAGES.alternative),
    next: cursor.next,
    previous: cursor.previous,
  }),
  undefined,
  { enabled: () => !reasonOpen.value },
);
</script>

<template>
  <div class="flex flex-col gap-6">
    <section class="flex flex-wrap items-center gap-3">
      <h2 class="text-lg font-semibold">Lead review</h2>
      <select v-model="campaignId" aria-label="Campaign" class="h-8 rounded-md border border-border bg-surface px-2 text-sm">
        <option v-for="c in campaigns.rows.value" :key="c.id" :value="c.id">{{ c.name }}</option>
      </select>
      <select v-model="stageFilter" aria-label="Stage" class="h-8 rounded-md border border-border bg-surface px-2 text-sm">
        <option value="">All stages</option>
        <option value="strong">Strong</option>
        <option value="needs_check">Needs check</option>
      </select>
      <span class="text-sm text-muted-foreground">
        {{ cursor.count.value ? `${cursor.index.value + 1} of ${cursor.count.value}` : '' }} · keys: Q qualify, D disqualify, A alternative, N next, P previous
      </span>
    </section>

    <StateView :loading="cursor.isLoading.value" :error="cursor.error.value" :empty="!lead" empty-text="No leads in this campaign." @retry="cursor.refetch()">
      <div v-if="lead" class="flex flex-col gap-6">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-semibold">{{ lead.company_name }}</span>
          <span class="text-sm text-muted-foreground">{{ lead.stage_label }}</span>
          <span class="flex-1" />
          <Button size="sm" :disabled="!cursor.hasPrevious.value" @click="cursor.previous()">Previous</Button>
          <Button size="sm" :disabled="!cursor.hasNext.value" @click="cursor.next()">Next</Button>
          <Button size="sm" variant="primary" :pending="move.pending.value" @click="decide(OUTCOME_STAGES.qualify)">Qualify (Q)</Button>
          <Button size="sm" variant="danger" @click="reasonOpen = true">Disqualify (D)</Button>
          <Button size="sm" @click="decide(OUTCOME_STAGES.alternative)">Alternative services (A)</Button>
          <DraftMessageButton :enrollment-id="lead.id" />
        </div>
        <p v-if="move.error.value" class="text-sm text-danger" role="alert">{{ move.error.value.userMessage }}</p>
        <div class="grid grid-cols-[3fr_2fr] gap-6">
          <ScreenshotPane :company-id="companyId" :link-rules="LINK_RULES" />
          <div class="flex flex-col gap-4">
            <DecisionCard :company-id="companyId" :field-keys="DECISION_FIELDS" :enricher-id="registryId" />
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
    <ReasonDialog
      v-model:open="reasonOpen"
      title="Why disqualify?"
      required
      :choices="DISQUALIFY_REASONS"
      submit-label="Disqualify"
      :pending="move.pending.value"
      @submit="(reason) => decide(OUTCOME_STAGES.disqualify, reason ?? undefined)"
    />
  </div>
</template>
