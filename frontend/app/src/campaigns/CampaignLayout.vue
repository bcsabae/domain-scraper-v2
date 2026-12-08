<script setup lang="ts">
import { computed } from 'vue';
import { useCampaign } from '@crm/vue';
import { Badge, buttonClasses, CAMPAIGN_STATUS_LABELS, StateView } from '@crm/ui';
import { CAMPAIGNS_BACK, campaignTabs } from '../layout/navigation';
import PageHeader from '../layout/PageHeader.vue';
import RouteTabs from '../layout/RouteTabs.vue';

const props = defineProps<{ campaignId: string }>();

const campaign = useCampaign(() => props.campaignId);
const tabs = computed(() => campaignTabs(props.campaignId));
const statusLabel = computed(() => {
  const status = campaign.row.value?.status;
  if (!status || status === 'active') return null;
  return CAMPAIGN_STATUS_LABELS[status as keyof typeof CAMPAIGN_STATUS_LABELS] ?? status;
});
</script>

<template>
  <PageHeader :title="campaign.row.value?.name ?? ''" :back="CAMPAIGNS_BACK">
    <template v-if="statusLabel" #badge><Badge>{{ statusLabel }}</Badge></template>
  </PageHeader>
  <StateView :loading="campaign.isLoading.value" :error="campaign.error.value" :empty="!campaign.row.value" @retry="campaign.refetch()">
    <template #empty>
      <p>This campaign does not exist in this workspace, or it was removed.</p>
      <RouterLink :to="CAMPAIGNS_BACK.to" :class="buttonClasses({ size: 'sm' })">Back to campaigns</RouterLink>
    </template>
    <RouteTabs :tabs="tabs" label="Campaign" />
    <div class="pt-6">
      <RouterView />
    </div>
  </StateView>
</template>
