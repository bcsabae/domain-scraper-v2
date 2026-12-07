<script setup lang="ts">
import { computed, ref } from 'vue';
import { asArray, asObject, asText } from '@crm/core';
import { combineReads, contactCandidates, useAction, useLatestCrawl, useRow, type ContactCandidate } from '@crm/vue';
import Badge from '../primitives/Badge.vue';
import Button from '../primitives/Button.vue';
import ActionError from '../parts/ActionError.vue';
import StateView from '../parts/StateView.vue';

const props = withDefaults(
  defineProps<{
    companyId: string | null | undefined;
    noiseDomains?: readonly string[];
    noisePatterns?: readonly RegExp[];
  }>(),
  { noiseDomains: () => [], noisePatterns: () => [] },
);
const emit = defineEmits<{ picked: [contactId: string] }>();

const company = useRow('company_detail', () => props.companyId);
const crawl = useLatestCrawl(() => props.companyId);
const pick = useAction('pick_contact');
const setPrimary = useAction('set_primary_contact');
const showAll = ref(false);
const reads = combineReads(company, crawl);
const pickingKey = ref<string | null>(null);

const ownDomains = computed(() =>
  asArray(company.row.value?.presences).flatMap((entry) => {
    const presence = asObject(entry);
    const identifier = asText(presence.identifier);
    return presence.kind === 'domain' && identifier ? [identifier] : [];
  }),
);

const candidates = computed(() =>
  contactCandidates({
    contacts: company.row.value?.contacts,
    primaryContactId: company.row.value?.primary_contact_id,
    extracts: crawl.run.value?.extracts,
    ownDomains: ownDomains.value,
    noiseDomains: props.noiseDomains,
    noisePatterns: props.noisePatterns,
  }),
);
const hiddenCount = computed(() => candidates.value.filter((c) => c.noise).length);
const visible = computed(() => (showAll.value ? candidates.value : candidates.value.filter((c) => !c.noise)));
const error = computed(() => pick.error.value ?? setPrimary.error.value);
const allowed = computed(() => pick.allowed.value && setPrimary.allowed.value);

async function choose(candidate: ContactCandidate) {
  const companyId = props.companyId;
  if (!companyId) return;
  pick.reset();
  setPrimary.reset();
  pickingKey.value = candidate.key;
  try {
    if (candidate.contactId) {
      await setPrimary.run({ p_company_id: companyId, p_contact_id: candidate.contactId });
      emit('picked', candidate.contactId);
    } else {
      const id = await pick.run({
        p_company_id: companyId,
        ...(candidate.email ? { p_email: candidate.email } : {}),
        ...(candidate.phone ? { p_phone: candidate.phone } : {}),
        ...(candidate.name ? { p_name: candidate.name } : {}),
        ...(candidate.pageUrl ? { p_source_url: candidate.pageUrl } : {}),
      });
      emit('picked', id);
    }
  } catch {
    return;
  } finally {
    pickingKey.value = null;
  }
}
</script>

<template>
  <section class="flex flex-col gap-2" aria-label="Contact picker">
    <header class="flex items-center justify-between">
      <h3 class="text-sm font-semibold">Contact</h3>
      <button v-if="hiddenCount > 0" type="button" class="text-xs text-primary hover:underline" @click="showAll = !showAll">
        {{ showAll ? 'Hide likely noise' : `Show all (${hiddenCount} hidden)` }}
      </button>
    </header>
    <StateView
      :loading="reads.isLoading.value"
      :error="reads.error.value"
      :empty="visible.length === 0"
      :empty-text="hiddenCount > 0 ? 'Only likely noise was found. Use Show all to see it.' : 'No email or phone found yet.'"
      @retry="reads.refetch()"
    >
      <ul class="flex flex-col divide-y divide-border rounded-md border border-border">
        <li
          v-for="candidate in visible"
          :key="candidate.key"
          :data-personal="candidate.personal || undefined"
          :class="['flex items-start justify-between gap-3 px-3 py-2 text-sm', candidate.personal ? 'bg-primary/5' : '', candidate.noise ? 'opacity-60' : '']"
        >
          <div class="flex min-w-0 flex-col gap-0.5">
            <span class="flex flex-wrap items-center gap-1.5">
              <span v-if="candidate.name" class="font-semibold">{{ candidate.name }}</span>
              <span v-if="candidate.email" :class="candidate.personal ? 'font-medium' : ''">{{ candidate.email }}</span>
              <Badge v-if="candidate.isPrimary" tone="success">Primary</Badge>
              <Badge v-if="candidate.personal" tone="info">Person</Badge>
              <Badge v-if="candidate.ownDomain">Own domain</Badge>
              <Badge v-if="candidate.noise" tone="warning">Likely noise</Badge>
            </span>
            <span v-if="candidate.phone || candidate.role" class="text-xs text-muted-foreground">
              {{ [candidate.role, candidate.phone].filter(Boolean).join(' · ') }}
            </span>
            <span v-if="candidate.variants.length" class="text-xs text-muted-foreground">Also seen as {{ candidate.variants.join(', ') }}</span>
            <a v-if="candidate.pageUrl" :href="candidate.pageUrl" target="_blank" rel="noopener noreferrer" class="truncate text-xs text-muted-foreground hover:underline">Found on {{ candidate.pageUrl }}</a>
          </div>
          <Button
            v-if="allowed && !candidate.isPrimary"
            size="sm"
            :pending="pickingKey === candidate.key"
            :disabled="pickingKey !== null"
            :aria-label="`Pick ${candidate.name ?? candidate.email ?? candidate.phone}`"
            @click="choose(candidate)"
          >Pick</Button>
        </li>
      </ul>
    </StateView>
    <ActionError :error="error" />
  </section>
</template>
