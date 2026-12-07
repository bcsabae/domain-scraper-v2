<script setup lang="ts">
import { workspaceSettingsSchema } from '@crm/core';
import { useWorkspaceSettingsEditor } from '@crm/vue';
import StateView from '../../parts/StateView.vue';
import SaveBar from '../../parts/SaveBar.vue';
import JsonEditor from '../json/JsonEditor.vue';

const { workspace, draft, dirty, saved, checks, save, mayEdit, submit } = useWorkspaceSettingsEditor();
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
