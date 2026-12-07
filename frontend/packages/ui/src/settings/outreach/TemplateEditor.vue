<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  placeholdersIn,
  templateToDraft,
  useDraft,
  useSavedNotice,
  useSettingsReport,
  useTemplateSave,
  useTemplates,
  validateTemplate,
  type TemplateErrors,
} from '@crm/vue';
import Badge from '../../primitives/Badge.vue';
import Button from '../../primitives/Button.vue';
import Input from '../../primitives/Input.vue';
import Textarea from '../../primitives/Textarea.vue';
import ActionButton from '../../parts/ActionButton.vue';
import StateView from '../../parts/StateView.vue';
import FormField from '../../parts/FormField.vue';
import RecordPicker from '../../parts/RecordPicker.vue';
import SaveBar from '../../parts/SaveBar.vue';
import { nameClash } from '../nameClash';
import TemplatePreview from './TemplatePreview.vue';
import { formatDateTime } from '../../parts/format';
import { templateProblemText } from '../settingsText';

const props = defineProps<{ previewCampaignId?: string | null }>();

const templates = useTemplates();
const selectedKey = ref<string | null>(null);
const family = computed(() => templates.families.value.find((f) => f.key === selectedKey.value) ?? null);
const { draft, dirty } = useDraft(family, templateToDraft, { identity: selectedKey });
const { saved, markSaved } = useSavedNotice(dirty);

const items = computed(() => templates.families.value.map((f) => ({ id: f.key, label: f.active ? `${f.key} (v${f.active.version})` : `${f.key} (no active version)` })));
const keyClash = computed(() => nameClash(templates.families.value.map((f) => ({ id: f.key, name: f.key })), draft.value.key, selectedKey.value, 'template'));
const problems = computed<TemplateErrors>(() => validateTemplate(draft.value));
const errorText = (field: keyof TemplateErrors) => (field === 'key' && keyClash.value) || templateProblemText(problems.value[field], field);
const hasErrors = computed(() => Object.keys(problems.value).length > 0 || !!keyClash.value);
const placeholders = computed(() => placeholdersIn(draft.value.subject, draft.value.body));
const attempted = ref(false);
const shown = (field: keyof TemplateErrors) => (attempted.value || dirty.value ? errorText(field) : null);

const save = useTemplateSave();

function loadVersion(subject: string | null, body: string) {
  draft.value = { ...draft.value, subject: subject ?? '', body };
}

async function submit(): Promise<boolean> {
  attempted.value = true;
  if (hasErrors.value) return false;
  const key = draft.value.key;
  if ((await save.submit(draft.value)) === null) return false;
  selectedKey.value = key;
  markSaved();
  return true;
}

useSettingsReport({ dirty, saved, save: submit });
</script>

<template>
  <div class="flex flex-col gap-4">
    <StateView :loading="templates.isLoading.value" :error="templates.error.value" @retry="templates.refetch()">
      <div class="grid grid-cols-2 gap-4">
        <FormField label="Template" tag="div">
          <RecordPicker v-model="selectedKey" label="Template" :items="items" new-label="New template…" />
        </FormField>
        <FormField label="Key" :error="shown('key')" :hint="family ? 'Saving adds a new version of this key.' : 'Steps refer to the template by this key.'">
          <Input v-model="draft.key" :disabled="!!family" :invalid="!!shown('key')" />
        </FormField>
      </div>
      <FormField label="Subject" :error="shown('subject')">
        <Input v-model="draft.subject" :invalid="!!shown('subject')" />
      </FormField>
      <FormField label="Body" :error="shown('body')" hint="Plain text. The sender's signature is added when sending.">
        <Textarea v-model="draft.body" :rows="8" class="font-mono" />
      </FormField>
      <div class="flex flex-wrap items-center gap-2 text-sm" aria-label="Placeholders">
        <span class="text-muted-foreground">Placeholders:</span>
        <Badge v-for="name in placeholders" :key="name" tone="info">{{ name }}</Badge>
        <span v-if="placeholders.length === 0" class="text-muted-foreground">none</span>
      </div>
      <label class="flex items-center gap-2 text-sm">
        <input v-model="draft.activate" type="checkbox" />
        <span>Make the new version active right away</span>
      </label>
      <SaveBar
        label="Save as new version"
        :pending="save.pending.value"
        :disabled="(!dirty && !!family) || !!keyClash"
        :allowed="save.allowed.value"
        :saved="saved"
        :error="save.error.value"
        @save="submit"
      />
      <section v-if="family" class="flex flex-col gap-2">
        <h4 class="text-sm font-semibold">Versions</h4>
        <table class="w-full text-sm">
          <tbody>
            <tr v-for="version in family.versions" :key="version.id" class="border-b border-border">
              <td class="py-2 pr-2 font-medium">v{{ version.version }}</td>
              <td class="py-2 pr-2">
                <Badge v-if="version.active" tone="success">Active</Badge>
              </td>
              <td class="py-2 pr-2 text-muted-foreground">{{ formatDateTime(version.created_at) }}</td>
              <td class="py-2 pr-2 text-muted-foreground">{{ version.subject }}</td>
              <td class="flex justify-end gap-2 py-2">
                <Button size="sm" variant="ghost" @click="loadVersion(version.subject, version.body)">Load text</Button>
                <ActionButton v-if="!version.active" action="activate_template" :args="{ p_id: version.id }" size="sm">Activate v{{ version.version }}</ActionButton>
              </td>
            </tr>
          </tbody>
        </table>
      </section>
      <section class="flex flex-col gap-2">
        <h4 class="text-sm font-semibold">Preview on a lead</h4>
        <TemplatePreview :subject="draft.subject" :body="draft.body" :campaign-id="props.previewCampaignId" />
      </section>
    </StateView>
  </div>
</template>
