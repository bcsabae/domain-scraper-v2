<script setup lang="ts">
import { computed } from 'vue';
import { configKeyGroups, scrapeProfileConfigSchema, scrapeProfileSecretRefsSchema } from '@crm/core';
import { scrapeProfileBase, useScrapeProfileEditor, useSession } from '@crm/vue';
import Input from '../../primitives/Input.vue';
import StateView from '../../parts/StateView.vue';
import JsonEditor from '../json/JsonEditor.vue';
import FormField from '../../parts/FormField.vue';
import RecordPicker from '../../parts/RecordPicker.vue';
import SaveBar from '../../parts/SaveBar.vue';
import { nameClash } from '../nameClash';

const session = useSession();
const { records: profiles, selectedId, selected, draft, dirty, saved, checks, save, submit } = useScrapeProfileEditor();

const items = computed(() => profiles.rows.value.map((p) => ({ id: p.id, label: p.is_default ? `${p.name} (default)` : p.name })));
const base = computed(() => scrapeProfileBase(profiles.rows.value, selectedId.value));
const baseOrigin = computed(() =>
  profiles.rows.value.some((p) => p.is_default && p.id !== selectedId.value) ? 'The built-in defaults with the workspace default profile on top.' : 'The built-in defaults.',
);
const keyGroups = configKeyGroups(scrapeProfileConfigSchema);
const nameProblem = computed(() => (draft.value.name.trim() ? nameClash(profiles.rows.value, draft.value.name, selectedId.value, 'profile') : 'Give the profile a name.'));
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
      <details :key="selectedId ?? 'new'" :open="!selectedId" class="rounded-md border border-border p-3 text-sm">
        <summary class="cursor-pointer font-medium">Defaults this profile builds on</summary>
        <div class="mt-3 flex flex-col gap-3">
          <p class="text-muted-foreground">{{ baseOrigin }} Copy only the keys you want to change into the configuration above.</p>
          <JsonEditor :model-value="base" :schema="scrapeProfileConfigSchema" label="Default configuration" readonly :rows="10" />
          <div class="flex flex-col gap-1" aria-label="Available keys">
            <span class="font-medium">Available keys</span>
            <dl class="grid grid-cols-[12rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
              <template v-for="group in keyGroups" :key="group.section">
                <dt class="font-mono">{{ group.section }}</dt>
                <dd class="font-mono text-muted-foreground">{{ group.keys.length ? group.keys.join(', ') : 'any name' }}</dd>
              </template>
            </dl>
          </div>
        </div>
      </details>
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
