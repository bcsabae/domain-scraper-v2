<script setup lang="ts">
import { computed } from 'vue';
import { useRow } from '@crm/vue';
import Badge from '../primitives/Badge.vue';
import StateView from '../parts/StateView.vue';
import SendChoices from './SendChoices.vue';
import { deliveryLabel, formatWhen, messageStatusLook } from './messageStatus';

const props = defineProps<{ messageId: string | null | undefined; now?: () => Date }>();
const emit = defineEmits<{ done: [] }>();

const message = useRow('inbox', () => props.messageId);
const row = computed(() => message.row.value);
const look = computed(() => (row.value ? messageStatusLook(row.value.status) : null));
const delivery = computed(() => deliveryLabel(row.value?.delivery));
const when = computed(() => {
  const m = row.value;
  if (!m) return null;
  if (m.status === 'scheduled') return formatWhen(m.scheduled_at) ? `Goes out ${formatWhen(m.scheduled_at)}` : null;
  if (m.sent_at) return `${m.direction === 'in' ? 'Received' : 'Sent'} ${formatWhen(m.sent_at)}`;
  return `Created ${formatWhen(m.created_at)}`;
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
          <dl class="grid grid-cols-[4rem_1fr] gap-x-2 text-sm">
            <dt class="text-muted-foreground">To</dt>
            <dd>{{ [row.contact_name, row.to_email].filter(Boolean).join(' · ') || '—' }}</dd>
            <dt class="text-muted-foreground">From</dt>
            <dd>{{ row.sender_email ?? '—' }}</dd>
            <dt class="text-muted-foreground">Lead</dt>
            <dd>{{ row.company_name ?? '—' }}</dd>
          </dl>
        </header>
        <div class="max-h-[28rem] overflow-auto rounded-md bg-muted p-3 text-sm whitespace-pre-wrap">{{ row.body ?? '' }}</div>
        <p v-if="row.status === 'draft'" class="text-xs text-muted-foreground">
          The text of a draft cannot be edited here. It was filled from the template and the lead's fields.
        </p>
        <SendChoices :message="row" :now="now" @done="emit('done')" />
      </template>
    </StateView>
  </article>
</template>
