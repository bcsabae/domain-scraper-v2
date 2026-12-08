<script setup lang="ts">
import type { OtherCampaign } from '@crm/vue';
import Badge from '../primitives/Badge.vue';

withDefaults(defineProps<{ otherCampaigns: readonly OtherCampaign[]; known?: boolean }>(), { known: false });
</script>

<template>
  <Badge v-for="other in otherCampaigns" :key="other.campaignId" tone="warning">
    Known: {{ other.campaignName ?? 'Another campaign' }}<template v-if="other.stageLabel"> · {{ other.stageLabel }}</template>
  </Badge>
  <Badge v-if="known && !otherCampaigns.length" tone="warning">Known company</Badge>
</template>
