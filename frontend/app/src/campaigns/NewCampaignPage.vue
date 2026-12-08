<script setup lang="ts">
import { useRouter } from 'vue-router';
import { useSettingsScope } from '@crm/vue';
import { CampaignForm, SettingsSection } from '@crm/ui';
import { CAMPAIGNS_BACK, campaignRoute, ROUTES } from '../layout/navigation';
import PageHeader from '../layout/PageHeader.vue';
import UnsavedChanges from '../layout/UnsavedChanges.vue';
import { useLeaveGuard } from '../layout/useLeaveGuard';

const router = useRouter();
const guard = useLeaveGuard(useSettingsScope());

function open(campaignId: string) {
  guard.allowNextLeave();
  void router.push(campaignRoute(campaignId, ROUTES.campaignSetup));
}
</script>

<template>
  <PageHeader title="New campaign" :back="CAMPAIGNS_BACK" />
  <div class="max-w-4xl">
    <SettingsSection title="Campaign" description="Give it a name. Everything else starts from your latest campaign; rules, reasons and follow-ups are set on the next page.">
      <CampaignForm quick-create @saved="open" />
    </SettingsSection>
  </div>
  <UnsavedChanges :guard="guard" />
</template>
