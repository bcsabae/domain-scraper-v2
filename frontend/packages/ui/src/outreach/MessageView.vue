<script setup lang="ts">
import { computed } from 'vue';
import { useRow, useSendJob } from '@crm/vue';
import Badge from '../primitives/Badge.vue';
import { formatDateTime, jobErrorText } from '../parts/format';
import StateView from '../parts/StateView.vue';
import SendChoices from './SendChoices.vue';
import DraftMessageButton from './DraftMessageButton.vue';
import { deliveryLabel, messageStatusLook, templateVersionLabel } from './messageStatus';

const props = defineProps<{ messageId: string | null | undefined; now?: () => Date }>();
const emit = defineEmits<{ done: [] }>();

const message = useRow('inbox', () => props.messageId);
const row = computed(() => message.row.value);
const look = computed(() => (row.value ? messageStatusLook(row.value.status) : null));
const failed = computed(() => row.value?.status === 'failed');
const sendJob = useSendJob(() => props.messageId, { enabled: failed });
const failure = computed(() => jobErrorText(sendJob.latest.value?.last_error));
const delivery = computed(() => deliveryLabel(row.value?.delivery));
const template = useRow('templates', () => row.value?.template_id);
const templateLabel = computed(() => (template.row.value ? templateVersionLabel(template.row.value) : null));
const when = computed(() => {
  const m = row.value;
  if (!m) return null;
  if (m.status === 'scheduled') return formatDateTime(m.scheduled_at) ? `Goes out ${formatDateTime(m.scheduled_at)}` : null;
  if (m.sent_at) return `${m.direction === 'in' ? 'Received' : 'Sent'} ${formatDateTime(m.sent_at)}`;
  return `Created ${formatDateTime(m.created_at)}`;
});
</script>

<template>
  <article class="flex flex-col gap-3 rounded-md border border-border bg-surface p-4" aria-label="Message">
    <StateView :loading="message.isLoading.value" :error="message.error.value" :empty="!row" empty-text="Choose a message." @retry="message.refetch()">
      <template v-if="row && look">
        <header class="flex flex-col gap-1">
          <div class="flex flex-wrap items-center gap-2">
            <Badge :tone="look.tone">{{ look.label }}</Badge>
            <Badge v-if="delivery">{{ delivery }}</Badge>
            <span v-if="when" class="text-xs text-muted-foreground">{{ when }}</span>
          </div>
          <h3 class="text-base font-semibold">{{ row.subject || '(no subject)' }}</h3>
          <dl class="grid grid-cols-[5rem_1fr] gap-x-2 text-sm">
            <dt class="text-muted-foreground">To</dt>
            <dd>{{ [row.contact_name, row.to_email].filter(Boolean).join(' · ') || '—' }}</dd>
            <dt class="text-muted-foreground">From</dt>
            <dd>{{ row.sender_email ?? '—' }}</dd>
            <dt class="text-muted-foreground">Lead</dt>
            <dd>{{ row.company_name ?? '—' }}</dd>
            <template v-if="templateLabel">
              <dt class="text-muted-foreground">Template</dt>
              <dd>{{ templateLabel }}</dd>
            </template>
          </dl>
        </header>
        <div class="max-h-[28rem] overflow-auto rounded-md bg-muted p-3 text-sm whitespace-pre-wrap">{{ row.body ?? '' }}</div>
        <p v-if="row.status === 'draft'" class="text-xs text-muted-foreground">
          The text of a draft cannot be edited here. It was filled from the template and the lead's fields.
        </p>
        <div v-if="failed" class="flex flex-col items-start gap-2 rounded-md border border-danger/40 bg-danger/5 p-3 text-sm" role="status">
          <p class="font-medium text-danger">This email was not sent{{ failure ? `: ${failure}` : '.' }}</p>
          <p class="text-xs text-muted-foreground">A failed email cannot be retried. Fix the cause (reconnect the mailbox, check the address), then draft again for this lead.</p>
          <DraftMessageButton v-if="row.enrollment_id" :enrollment-id="row.enrollment_id" label="Draft again" />
        </div>
        <p v-else-if="row.status === 'cancelled'" class="text-xs text-muted-foreground" role="status">
          This email was still waiting when the lead replied, so it will not go out.
        </p>
        <SendChoices :message="row" :now="now" @done="emit('done')" />
      </template>
    </StateView>
  </article>
</template>
