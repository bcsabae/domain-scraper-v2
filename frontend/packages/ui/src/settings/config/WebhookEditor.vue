<script setup lang="ts">
import { computed } from 'vue';
import { WEBHOOK_EVENTS, webhookFilterSchema, webhookOptionsSchema } from '@crm/core';
import { useAction, useProblemFlags, useRecordDraft, useSavedNotice, useSession, useWebhooks } from '@crm/vue';
import Badge from '../../primitives/Badge.vue';
import Input from '../../primitives/Input.vue';
import ActionButton from '../../parts/ActionButton.vue';
import StateView from '../../parts/StateView.vue';
import JsonEditor from '../json/JsonEditor.vue';
import FormField from '../parts/FormField.vue';
import RecordPicker from '../parts/RecordPicker.vue';
import SaveBar from '../parts/SaveBar.vue';
import SelectInput from '../parts/SelectInput.vue';
import { webhookToDraft, webhookUrlProblem, webhookValues } from './webhookDraft';

const webhooks = useWebhooks();
const session = useSession();
const { selectedId, selected, draft, dirty } = useRecordDraft(webhooks.rows, webhookToDraft);
const { saved, markSaved } = useSavedNotice(dirty);
const checks = useProblemFlags();

const items = computed(() => webhooks.rows.value.map((w) => ({ id: w.id, label: `${w.event} → ${w.url}` })));
const eventOptions = WEBHOOK_EVENTS.map((event) => ({ value: event, label: event === 'manual' ? 'manual (sent by hand)' : event }));
const urlLocked = computed(() => !!selected.value?.has_secret && !session.isOwner);
const urlProblem = computed(() => (dirty.value ? webhookUrlProblem(draft.value.url) : null));
const save = useAction('save_webhook', {
  onSuccess: (id) => {
    selectedId.value = id;
    markSaved();
  },
});

function submit() {
  void save.run({ p_values: webhookValues(draft.value, selectedId.value, session.isOwner) }).catch(() => undefined);
}
</script>

<template>
  <StateView :loading="webhooks.isLoading.value" :error="webhooks.error.value" @retry="webhooks.refetch()">
    <div class="flex flex-col gap-4">
      <div class="grid grid-cols-2 gap-4">
        <FormField label="Webhook" tag="div">
          <RecordPicker v-model="selectedId" label="Webhook" :items="items" new-label="New webhook…" />
        </FormField>
        <FormField label="Event">
          <SelectInput v-model="draft.event" :options="eventOptions" />
        </FormField>
      </div>
      <FormField label="Address" :error="urlProblem" :hint="urlLocked ? 'This webhook is signed; only the owner changes its address.' : null">
        <Input v-model="draft.url" type="url" :disabled="urlLocked" :invalid="!!urlProblem" />
      </FormField>
      <div class="grid grid-cols-2 gap-4">
        <FormField label="Filter" tag="div" hint="A condition on the event data; {} sends every event. Not checked by the server, so a typo never matches.">
          <JsonEditor v-model="draft.filter" :schema="webhookFilterSchema" label="Filter" :rows="6" @problems="checks.report('filter')($event)" />
        </FormField>
        <FormField label="Options" tag="div" hint="Stored with the webhook.">
          <JsonEditor v-model="draft.options" :schema="webhookOptionsSchema" label="Options" :rows="6" @problems="checks.report('options')($event)" />
        </FormField>
      </div>
      <div class="flex flex-col gap-2 text-sm">
        <div class="flex items-center gap-2">
          <span class="font-medium">Signing</span>
          <Badge :tone="selected?.has_secret ? 'success' : 'neutral'">{{ selected?.has_secret ? 'Signed' : 'Not signed' }}</Badge>
        </div>
        <template v-if="session.isOwner">
          <FormField label="Secret reference" optional hint="The reference returned when the secret was stored. Empty keeps the current one.">
            <Input v-model="draft.secretRef" :disabled="draft.removeSecret" />
          </FormField>
          <label v-if="selected?.has_secret" class="flex items-center gap-2">
            <input v-model="draft.removeSecret" type="checkbox" />
            <span>Stop signing (remove the secret reference)</span>
          </label>
        </template>
        <span v-else class="text-muted-foreground">Only the owner sets or changes the signing secret.</span>
      </div>
      <SaveBar
        :label="selectedId ? 'Save webhook' : 'Create webhook'"
        :pending="save.pending.value"
        :disabled="!!webhookUrlProblem(draft.url) || checks.any.value || (!!selectedId && !dirty)"
        :allowed="save.allowed.value"
        :saved="saved"
        :error="save.error.value"
        @save="submit"
      />
      <div v-if="selectedId" class="flex justify-end">
        <ActionButton
          action="delete_webhook"
          :args="{ p_id: selectedId }"
          variant="danger"
          size="sm"
          :confirm="{ title: 'Delete this webhook?', text: 'Deliveries that are still queued fail.', confirmLabel: 'Delete', destructive: true }"
          @done="selectedId = null"
        >
          Delete webhook
        </ActionButton>
      </div>
    </div>
  </StateView>
</template>
