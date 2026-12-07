<script setup lang="ts">
import { useEnricherRun } from '@crm/vue';
import Button from '../primitives/Button.vue';
import ActionError from '../parts/ActionError.vue';
import StatusChip from '../parts/StatusChip.vue';
import { jobErrorText } from '../parts/format';

const props = withDefaults(defineProps<{ enricherId: string; companyId: string; label?: string; statusLabel?: string }>(), {
  label: 'Run again',
  statusLabel: 'Last run',
});

const runner = useEnricherRun(() => props.enricherId, () => props.companyId);
</script>

<template>
  <span v-if="runner.allowed.value" class="inline-flex flex-wrap items-center gap-2">
    <Button size="sm" :pending="runner.pending.value" @click="runner.trigger()">{{ label }}</Button>
    <StatusChip :label="statusLabel" :status="runner.status.value" :error="jobErrorText(runner.lastError.value)" />
    <span v-if="runner.nothingQueued.value" class="text-xs text-muted-foreground" role="status">
      Nothing was queued: a run is already waiting, the condition does not match, or it ran recently.
    </span>
    <ActionError :error="runner.error.value" />
  </span>
</template>
