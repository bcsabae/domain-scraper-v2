<script setup lang="ts">
import { computed } from 'vue';
import { parseStageCounts, useMessageCounts, type PipelineStage } from '@crm/vue';
import { ActionError, Badge, CAMPAIGN_STATUS_LABELS, Spinner, formatDate, formatNumber } from '@crm/ui';
import { campaignRoute } from '../layout/navigation';
import { useRowLink } from '../layout/useRowLink';
import { FUNNEL_COLUMNS, waitingItems, type CampaignSummary } from './campaignSummary';
import { waitingLabel, waitingTarget, waitingTone } from './waitingText';

const props = defineProps<{ campaign: CampaignSummary; stages: readonly PipelineStage[] }>();

const target = computed(() => campaignRoute(props.campaign.id));
const openFromRow = useRowLink(target);
const statusLabel = computed(() => (props.campaign.status === 'active' ? null : (CAMPAIGN_STATUS_LABELS[props.campaign.status as keyof typeof CAMPAIGN_STATUS_LABELS] ?? props.campaign.status)));

const messages = useMessageCounts(() => props.campaign.id);
const counts = computed(() => parseStageCounts(props.campaign.stage_counts));
const funnel = computed(() => FUNNEL_COLUMNS.map((column) => ({ heading: column.heading, value: column.value(props.campaign, props.stages, counts.value) })));
const waiting = computed(() =>
  messages.counts.value
    ? waitingItems(props.stages, counts.value, messages.counts.value).map((item) => ({ ...item, to: waitingTarget(item, props.campaign.id, props.stages, counts.value) }))
    : null,
);
</script>

<template>
  <tr class="cursor-pointer" @click="openFromRow">
    <td class="min-w-64">
      <div class="flex items-center gap-2">
        <RouterLink :to="target" class="line-clamp-2 font-medium hover:underline" :title="campaign.name">{{ campaign.name }}</RouterLink>
        <Badge v-if="statusLabel">{{ statusLabel }}</Badge>
      </div>
      <div class="text-xs text-muted-foreground">Started {{ formatDate(campaign.created_at) }}</div>
    </td>
    <td class="min-w-72">
      <ActionError v-if="messages.error.value" :error="messages.error.value" />
      <Spinner v-else-if="waiting === null" class="size-4 text-muted-foreground" aria-label="Loading" />
      <div v-else-if="waiting.length" class="flex flex-wrap gap-1.5">
        <template v-for="item in waiting" :key="`${item.key}:${item.stage?.key ?? ''}`">
          <RouterLink v-if="item.to" :to="item.to" class="rounded-full hover:underline hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary">
            <Badge :tone="waitingTone(item)">{{ waitingLabel(item) }}</Badge>
          </RouterLink>
          <Badge v-else :tone="waitingTone(item)">{{ waitingLabel(item) }}</Badge>
        </template>
      </div>
      <span v-else class="text-xs text-muted-foreground">Nothing waiting</span>
    </td>
    <td v-for="cell in funnel" :key="cell.heading" data-align="end" class="tabular-nums" :class="cell.value ? '' : 'text-muted-foreground'">
      {{ formatNumber(cell.value) ?? '' }}
    </td>
  </tr>
</template>
