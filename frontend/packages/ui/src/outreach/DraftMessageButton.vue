<script setup lang="ts">
import { computed } from 'vue';
import { missingPlaceholders, useAction, useNotices, useView } from '@crm/vue';
import Button from '../primitives/Button.vue';
import ActionError from '../parts/ActionError.vue';

const props = withDefaults(defineProps<{ enrollmentId: string; stepId?: string | null; label?: string }>(), { stepId: null, label: 'Draft email' });
const emit = defineEmits<{ drafted: [messageId: string] }>();

const notices = useNotices();
const draft = useAction('draft_message', {
  onSuccess: (id) => {
    notices.show({ text: 'Draft ready for review under Drafts.' });
    emit('drafted', id);
  },
});
const missing = computed(() => (draft.error.value?.reason === 'empty_placeholder' ? missingPlaceholders(draft.error.value.details) : []));
const definitions = useView('field_definitions', { columns: ['key', 'label'], count: null }, { enabled: () => missing.value.length > 0 });
const labels = computed(() => new Map(definitions.rows.value.flatMap((d) => (d.key ? [[d.key, d.label] as const] : []))));
const missingLabels = computed(() => missing.value.map((key) => labels.value.get(key) ?? key));

function run() {
  draft.reset();
  void draft.trigger({ p_enrollment_id: props.enrollmentId, ...(props.stepId ? { p_step_id: props.stepId } : {}) });
}
</script>

<template>
  <span v-if="draft.allowed.value" class="inline-flex flex-col items-start gap-1">
    <Button size="sm" :pending="draft.pending.value" @click="run">{{ label }}</Button>
    <ActionError :error="draft.error.value">
      <template v-if="missingLabels.length"> Missing: {{ missingLabels.join(', ') }}.</template>
    </ActionError>
  </span>
</template>
