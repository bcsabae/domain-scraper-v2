<script setup lang="ts">
import { computed } from 'vue';
import { canCall, workspaceSettingsSchema, type Json } from '@crm/core';
import { useAction, useCurrentWorkspace, useDraft, useProblemFlags, useSavedNotice, useSession } from '@crm/vue';
import StateView from '../../parts/StateView.vue';
import JsonEditor from '../json/JsonEditor.vue';
import SaveBar from '../parts/SaveBar.vue';
import { workspaceSettingsChange } from './workspaceSettingsDraft';

const session = useSession();
const workspace = useCurrentWorkspace();
const settings = computed<Json>(() => workspace.row.value?.settings ?? {});
const { draft, dirty } = useDraft(settings, (value) => value, () => workspace.row.value?.id ?? null);
const { saved, markSaved } = useSavedNotice(dirty);
const checks = useProblemFlags();
const mayEdit = computed(() => canCall('update_workspace_settings', session.role));
const save = useAction('update_workspace_settings', { onSuccess: markSaved });

function submit() {
  void save.run({ p_values: workspaceSettingsChange(settings.value, draft.value) }).catch(() => undefined);
}
</script>

<template>
  <StateView :loading="workspace.isLoading.value" :error="workspace.error.value" @retry="workspace.refetch()">
    <div class="flex flex-col gap-3">
      <JsonEditor
        v-model="draft"
        :schema="workspaceSettingsSchema"
        label="Workspace settings"
        :readonly="!mayEdit"
        :rows="8"
        @problems="checks.report('settings')($event)"
      />
      <p class="text-xs text-muted-foreground">
        Keys: recrawl_after_days, ingest_per_minute, ingest_campaign_id and packs. Removing a key clears it; packs stay.
      </p>
      <SaveBar
        label="Save workspace settings"
        :pending="save.pending.value"
        :disabled="!dirty || checks.any.value"
        :allowed="mayEdit"
        :saved="saved"
        :error="save.error.value"
        not-allowed-text="Only the owner changes workspace settings."
        @save="submit"
      />
    </div>
  </StateView>
</template>
