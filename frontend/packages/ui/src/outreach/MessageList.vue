<script setup lang="ts">
import { watch } from 'vue';
import { MAX_PAGE_SIZE } from '@crm/core';
import { useMessageQueue, type MessageState } from '@crm/vue';
import Badge from '../primitives/Badge.vue';
import Button from '../primitives/Button.vue';
import StateView from '../parts/StateView.vue';
import TruncatedNotice from '../parts/TruncatedNotice.vue';
import { formatDateTime } from '../parts/format';
import { messageStatusLook } from './messageStatus';

const props = withDefaults(defineProps<{ state: MessageState; campaignId?: string | null; pageSize?: number }>(), { campaignId: null, pageSize: 25 });
const selected = defineModel<string | null>('selected', { default: null });

const queue = useMessageQueue(() => props.state, () => props.campaignId, { pageSize: () => props.pageSize });

const EMPTY_TEXT: Readonly<Record<MessageState, string>> = {
  drafts: 'No drafts to review.',
  follow_ups: 'No follow-ups are due.',
  queued: 'Nothing approved or scheduled.',
  sent: 'Nothing sent yet.',
  replies: 'No replies yet.',
  failed: 'No failed or cancelled emails.',
};

watch(queue.rows, (rows) => {
  if (!rows.some((r) => r.id === selected.value)) selected.value = rows[0]?.id ?? null;
});

function moment(row: { status: string; scheduled_at: string | null; sent_at: string | null; created_at: string }): string | null {
  return formatDateTime(row.status === 'scheduled' ? row.scheduled_at : (row.sent_at ?? row.created_at));
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <TruncatedNotice v-if="queue.stepsTruncated.value" :shown="MAX_PAGE_SIZE" :total="queue.stepTotal.value" noun="sequence steps" />
    <StateView :loading="queue.isLoading.value" :error="queue.error.value" :empty="queue.rows.value.length === 0" :empty-text="EMPTY_TEXT[state]" @retry="queue.refetch()">
      <ul class="flex flex-col divide-y divide-border rounded-md border border-border" role="listbox" :aria-label="`Messages: ${state}`">
        <li
          v-for="row in queue.rows.value"
          :key="row.id"
          role="option"
          :aria-selected="row.id === selected"
          tabindex="0"
          class="flex cursor-pointer flex-col gap-0.5 px-3 py-2 text-sm hover:bg-muted aria-selected:bg-primary/8"
          @click="selected = row.id"
          @keydown.enter="selected = row.id"
        >
          <span class="flex items-center justify-between gap-2">
            <span class="truncate font-medium">{{ row.company_name ?? row.to_email ?? '—' }}</span>
            <Badge :tone="messageStatusLook(row.status).tone">{{ messageStatusLook(row.status).label }}</Badge>
          </span>
          <span class="truncate">{{ row.subject || '(no subject)' }}</span>
          <span class="text-xs text-muted-foreground">{{ [row.contact_name ?? row.to_email, moment(row)].filter(Boolean).join(' · ') }}</span>
        </li>
      </ul>
      <div v-if="queue.hasPrevious.value || queue.hasNext.value" class="flex items-center justify-between text-xs text-muted-foreground">
        <Button size="sm" :disabled="!queue.hasPrevious.value" @click="queue.previous()">Previous</Button>
        <span>Page {{ queue.pageIndex.value + 1 }}{{ queue.pageCount.value ? ` of ${queue.pageCount.value}` : '' }}</span>
        <Button size="sm" :disabled="!queue.hasNext.value" @click="queue.next()">Next</Button>
      </div>
    </StateView>
  </div>
</template>
