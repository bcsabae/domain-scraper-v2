<script setup lang="ts">
import { computed, ref } from 'vue';
import { useNotices } from '@crm/vue';
import { ActionError, Badge, Button, KnownCampaignBadges, StateView, Textarea } from '@crm/ui';
import { usePasteDomains, type AddOutcome } from './usePasteDomains';

const props = withDefaults(defineProps<{ campaignId: string; closed?: boolean }>(), { closed: false });

const { list, check, clear, checked, counts, leaveOutKnown, toAdd, lastOutcome, checking, checkError, adding, addedSoFar, addError, allowed, add } = usePasteDomains(
  () => props.campaignId,
);
const notices = useNotices();
const text = ref('');

const addLabel = computed(() => (adding.value ? `Adding ${addedSoFar.value} of ${toAdd.value.length}…` : `Add ${toAdd.value.length} to campaign`));
const countLine = computed(() =>
  [
    `${counts.value.fresh} not known`,
    counts.value.known ? `${counts.value.known} known from other campaigns` : null,
    counts.value.inCampaign ? `${counts.value.inCampaign} already here` : null,
    list.value?.duplicates ? `${list.value.duplicates} ${list.value.duplicates === 1 ? 'duplicate' : 'duplicates'} merged` : null,
  ]
    .filter(Boolean)
    .join(' · '),
);

function outcomeText(outcome: AddOutcome): string {
  const parts = [`${outcome.added} added; their crawls start by themselves.`];
  if (outcome.alreadyIn) parts.push(`${outcome.alreadyIn} were already in this campaign.`);
  if (outcome.failed.length) parts.push(`Could not be added: ${outcome.failed.map((f) => `${f.domain} (${f.error.userMessage})`).join(', ')}.`);
  return parts.join(' ');
}

async function addToCampaign() {
  const outcome = await add();
  if (!outcome) return;
  text.value = '';
  notices.show({ text: outcomeText(outcome), tone: outcome.failed.length ? 'warning' : 'success' });
}
</script>

<template>
  <section aria-label="Paste domains" class="flex flex-col gap-3 rounded-md border border-border bg-surface p-5">
    <div>
      <h2 class="text-base font-semibold">Paste domains</h2>
      <p class="mt-1 text-sm text-muted-foreground">One per line, or separated by commas. Known companies are marked before anything is added.</p>
    </div>
    <template v-if="!list">
      <p v-if="lastOutcome" class="rounded-md bg-muted px-3 py-2 text-sm" role="status">Last paste: {{ outcomeText(lastOutcome) }}</p>
      <Textarea v-model="text" :rows="8" aria-label="Domains" placeholder="example.com&#10;https://www.another-example.org" :disabled="closed" />
      <Button class="self-start" :disabled="!text.trim() || closed" @click="check(text)">Check domains</Button>
    </template>
    <template v-else-if="list">
      <StateView
        :loading="checking"
        loading-text="Checking against known companies…"
        :error="checkError"
        :empty="!list.domains.length"
        empty-text="No domains in the pasted text."
      >
        <p class="text-sm font-medium" role="status">{{ countLine }}</p>
        <ul class="flex flex-col divide-y divide-border rounded-md border border-border" aria-label="Checked domains">
          <li v-for="item in checked" :key="item.domain" class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-sm">
            <span class="min-w-32 flex-1 truncate" :title="item.domain">{{ item.domain }}</span>
            <span class="flex flex-wrap justify-end gap-1">
              <Badge v-if="item.status === 'new'" tone="success">Not known</Badge>
              <Badge v-else-if="item.status === 'in_campaign'">Already in this campaign</Badge>
              <KnownCampaignBadges v-else :other-campaigns="item.otherCampaigns" known />
            </span>
          </li>
        </ul>
        <label v-if="counts.known" class="flex items-center gap-2 text-sm">
          <input v-model="leaveOutKnown" type="checkbox" />
          Leave out the {{ counts.known }} known from other campaigns
        </label>
      </StateView>
      <p v-if="list.invalid.length" class="rounded-md bg-warning/18 px-3 py-2 text-sm" role="note">
        Left out, not a domain: {{ list.invalid.map((entry) => `“${entry}”`).join(', ') }}
      </p>
      <ActionError :error="addError" variant="block" />
      <div class="flex flex-wrap items-center gap-2">
        <Button variant="primary" :disabled="!toAdd.length || checking || !!checkError || !allowed || closed" :pending="adding" @click="addToCampaign">
          {{ addLabel }}
        </Button>
        <Button variant="ghost" :disabled="adding" @click="clear()">Edit list</Button>
      </div>
    </template>
  </section>
</template>
