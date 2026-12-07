<script setup lang="ts">
import { computed, ref } from 'vue';
import { fillTemplate, unfilledPlaceholders, placeholdersIn, useLeadPreview } from '@crm/vue';
import StateView from '../../parts/StateView.vue';
import LeadPicker from './LeadPicker.vue';
import TemplateText from './TemplateText.vue';

const props = defineProps<{ subject: string; body: string; campaignId?: string | null }>();

const enrollmentId = ref<string | null>(null);
const preview = useLeadPreview(enrollmentId);
const subjectParts = computed(() => fillTemplate(props.subject, preview.values.value));
const bodyParts = computed(() => fillTemplate(props.body, preview.values.value));
const missing = computed(() => unfilledPlaceholders(placeholdersIn(props.subject, props.body), preview.values.value));
</script>

<template>
  <div class="flex flex-col gap-3 text-sm">
    <LeadPicker v-model="enrollmentId" :campaign-id="campaignId" label="Preview lead" />
    <p v-if="!enrollmentId" class="text-muted-foreground">Choose a lead to see the text with its data.</p>
    <StateView v-else :loading="preview.isLoading.value" :error="preview.error.value">
      <div class="flex flex-col gap-2 rounded-md border border-border bg-background p-3" aria-label="Preview">
        <TemplateText :parts="subjectParts" class="font-medium" />
        <TemplateText :parts="bodyParts" class="whitespace-pre-wrap" />
      </div>
      <p v-if="missing.length" class="text-danger" role="status">
        Missing for this lead: {{ missing.join(', ') }}. A draft for this lead would be refused until these have values.
      </p>
      <p v-else class="text-success" role="status">Every placeholder has a value for this lead.</p>
    </StateView>
    <p class="text-xs text-muted-foreground">The preview is filled in the browser; drafting checks the same values again.</p>
  </div>
</template>
