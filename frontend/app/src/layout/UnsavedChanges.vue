<script setup lang="ts">
import { Button, SettingsUnsavedDialog } from '@crm/ui';
import type { LeaveGuard } from './useLeaveGuard';

withDefaults(defineProps<{ guard: LeaveGuard; bar?: boolean }>(), { bar: false });

function showSection(label: string) {
  const section = [...document.querySelectorAll<HTMLElement>('section[aria-label]')].find((element) => element.getAttribute('aria-label') === label);
  section?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  section?.querySelector<HTMLElement>('[aria-invalid="true"], input, select, textarea')?.focus({ preventScroll: true });
}
</script>

<template>
  <div
    v-if="bar && guard.settings.dirty.value"
    role="region"
    aria-label="Unsaved changes"
    class="sticky bottom-4 z-20 mt-6 flex flex-wrap items-center gap-3 rounded-md border border-border bg-surface px-5 py-3 shadow-[0_-4px_12px_-8px_rgb(0_0_0/0.25)]"
  >
    <span class="flex flex-wrap items-center gap-1 text-sm">
      Unsaved changes<template v-if="guard.settings.dirtyLabels.value.length"> in</template>
      <button
        v-for="label in guard.settings.dirtyLabels.value"
        :key="label"
        type="button"
        class="rounded px-1 font-medium underline underline-offset-2 hover:bg-muted"
        @click="showSection(label)"
      >
        {{ label }}
      </button>
    </span>
    <span v-if="guard.settings.invalid.value" class="text-sm text-danger">Fix the marked fields before saving.</span>
    <span v-else-if="guard.failed.value" class="text-sm text-danger" role="alert">Some changes could not be saved. The sections still marked show why.</span>
    <Button class="ml-auto" variant="primary" :pending="guard.saving.value" :disabled="guard.settings.invalid.value" @click="guard.saveAll()">Save all</Button>
  </div>
  <SettingsUnsavedDialog
    :open="guard.dialog.open.value"
    :saving="guard.dialog.saving.value"
    :sections="guard.settings.dirtyLabels.value"
    :blocked="guard.settings.invalid.value"
    @save="guard.dialog.saveAndContinue()"
    @discard="guard.dialog.discardAndContinue()"
    @cancel="guard.dialog.cancel()"
  />
</template>
