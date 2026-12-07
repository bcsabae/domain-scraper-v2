<script setup lang="ts">
import { useEnricherRun } from '@crm/vue';
import Button from '../primitives/Button.vue';
import StatusChip from '../parts/StatusChip.vue';

const props = withDefaults(defineProps<{ enricherId: string; companyId: string; label?: string; statusLabel?: string }>(), {
  label: 'Run again',
  statusLabel: 'Last run',
});

const runner = useEnricherRun(() => props.enricherId, () => props.companyId);
</script>

<template>
  <span v-if="runner.allowed.value" class="inline-flex flex-wrap items-center gap-2">
    <Button size="sm" :pending="runner.pending.value" @click="runner.run().catch(() => undefined)">{{ label }}</Button>
    <StatusChip :label="statusLabel" :status="runner.status.value" :error="runner.lastError.value" />
    <span v-if="runner.nothingQueued.value" class="text-xs text-muted-foreground" role="status">
      Nothing was queued: a run is already waiting, the condition does not match, or it ran recently.
    </span>
    <span v-if="runner.error.value" class="text-xs text-danger" role="alert">{{ runner.error.value.userMessage }}</span>
  </span>
</template>
