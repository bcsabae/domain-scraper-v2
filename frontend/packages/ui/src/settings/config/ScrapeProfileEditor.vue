<script setup lang="ts">
import { computed } from 'vue';
import { scrapeProfileConfigSchema, scrapeProfileSecretRefsSchema } from '@crm/core';
import { useAction, useProblemFlags, useRecordDraft, useSavedNotice, useScrapeProfiles, useSession } from '@crm/vue';
import Input from '../../primitives/Input.vue';
import StateView from '../../parts/StateView.vue';
import JsonEditor from '../json/JsonEditor.vue';
import FormField from '../parts/FormField.vue';
import RecordPicker from '../parts/RecordPicker.vue';
import SaveBar from '../parts/SaveBar.vue';
import { nameClash } from '../parts/nameClash';
import { scrapeProfileToDraft, scrapeProfileValues } from './scrapeProfileDraft';

const profiles = useScrapeProfiles();
const session = useSession();
const { selectedId, selected, draft, dirty } = useRecordDraft(profiles.rows, (row) => scrapeProfileToDraft(row, profiles.rows.value.length === 0));
const { saved, markSaved } = useSavedNotice(dirty);
const checks = useProblemFlags();

const items = computed(() => profiles.rows.value.map((p) => ({ id: p.id, label: p.is_default ? `${p.name} (default)` : p.name })));
const nameProblem = computed(() => (draft.value.name.trim() ? nameClash(profiles.rows.value, draft.value.name, selectedId.value, 'profile') : 'Give the profile a name.'));
const save = useAction('save_scrape_profile', {
  onSuccess: (id) => {
    selectedId.value = id;
    markSaved();
  },
});

function submit() {
  void save.run({ p_values: scrapeProfileValues(draft.value, selectedId.value, session.isOwner) }).catch(() => undefined);
}
</script>

<template>
  <StateView :loading="profiles.isLoading.value" :error="profiles.error.value" @retry="profiles.refetch()">
    <div class="flex flex-col gap-4">
      <div class="grid grid-cols-2 gap-4">
        <FormField label="Scrape profile" tag="div">
          <RecordPicker v-model="selectedId" label="Scrape profile" :items="items" new-label="New profile…" />
        </FormField>
        <FormField label="Name" :error="dirty ? nameProblem : null">
          <Input v-model="draft.name" :invalid="dirty && !!nameProblem" />
        </FormField>
      </div>
      <label class="flex items-center gap-2 text-sm">
        <input v-model="draft.is_default" type="checkbox" />
        <span>Workspace default (used for recrawls and campaigns without their own profile)</span>
      </label>
      <FormField label="Configuration" tag="div" hint="Only the differences from the default are needed. Lists replace, objects merge.">
        <JsonEditor v-model="draft.config" :schema="scrapeProfileConfigSchema" label="Configuration" :rows="14" @problems="checks.report('config')($event)" />
      </FormField>
      <div class="flex flex-col gap-2 text-sm">
        <span class="font-medium">Secret references</span>
        <span class="text-muted-foreground">Stored: {{ selected?.secret_names?.length ? selected.secret_names.join(', ') : 'none' }}</span>
        <template v-if="session.isOwner">
          <label class="flex items-center gap-2">
            <input v-model="draft.replaceSecrets" type="checkbox" />
            <span>Replace the secret references</span>
          </label>
          <JsonEditor
            v-if="draft.replaceSecrets"
            v-model="draft.secret_refs"
            :schema="scrapeProfileSecretRefsSchema"
            label="Secret references"
            :rows="3"
            @problems="checks.report('secrets')($event)"
          />
        </template>
        <span v-else class="text-muted-foreground">Only the owner changes secret references.</span>
      </div>
      <SaveBar
        :label="selectedId ? 'Save profile' : 'Create profile'"
        :pending="save.pending.value"
        :disabled="!!nameProblem || checks.any.value || (!!selectedId && !dirty)"
        :allowed="save.allowed.value"
        :saved="saved"
        :error="save.error.value"
        @save="submit"
      />
    </div>
  </StateView>
</template>
