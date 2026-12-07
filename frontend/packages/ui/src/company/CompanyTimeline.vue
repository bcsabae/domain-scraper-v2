<script setup lang="ts">
import { ref } from 'vue';
import { useAction, useTimeline, useTimelineLabels, type TimelineSubject } from '@crm/vue';
import Button from '../primitives/Button.vue';
import Textarea from '../primitives/Textarea.vue';
import ActionError from '../parts/ActionError.vue';
import StateView from '../parts/StateView.vue';
import { formatDateTime } from '../parts/format';
import { timelineAuthor, timelineSummary } from './companyText';

const props = withDefaults(defineProps<{ id: string | null | undefined; subject?: TimelineSubject; pageSize?: number; title?: string }>(), {
  subject: 'company_id',
  pageSize: 30,
  title: 'Timeline',
});

const timeline = useTimeline(() => props.subject, () => props.id, { pageSize: () => props.pageSize });
const labels = useTimelineLabels();
const addNote = useAction('add_note');
const text = ref('');

async function submit() {
  const id = props.id;
  if (!id || !text.value.trim()) return;
  if ((await addNote.trigger({ p_subject: { [props.subject]: id }, p_text: text.value.trim() })) !== null) text.value = '';
}
</script>

<template>
  <section class="flex flex-col gap-3" :aria-label="title">
    <h3 class="text-sm font-semibold">{{ title }}</h3>
    <form v-if="addNote.allowed.value" class="flex flex-col gap-2" @submit.prevent="submit">
      <Textarea v-model="text" :rows="2" aria-label="Note" placeholder="Write a note…" />
      <div class="flex items-center gap-2">
        <Button type="submit" size="sm" variant="primary" :disabled="!text.trim() || !id" :pending="addNote.pending.value">Add note</Button>
        <ActionError :error="addNote.error.value" />
      </div>
    </form>
    <StateView :loading="timeline.isLoading.value" :error="timeline.error.value" :empty="timeline.rows.value.length === 0" empty-text="Nothing has happened here yet." @retry="timeline.refetch()">
      <ol class="flex flex-col gap-2">
        <li v-for="entry in timeline.rows.value" :key="entry.id" :class="['flex flex-col rounded-md px-3 py-2 text-sm', entry.type === 'note' ? 'border border-border bg-surface' : 'bg-muted']">
          <span :class="entry.type === 'note' ? 'whitespace-pre-wrap' : ''">{{ timelineSummary(entry, labels) }}</span>
          <span class="text-xs text-muted-foreground">{{ [entry.type === 'note' ? 'Note' : null, timelineAuthor(entry, labels.memberEmail), formatDateTime(entry.created_at)].filter(Boolean).join(' · ') }}</span>
        </li>
      </ol>
      <div v-if="timeline.hasNext.value" class="flex justify-center">
        <Button size="sm" @click="timeline.next()">Older</Button>
      </div>
      <div v-if="timeline.hasPrevious.value" class="flex justify-center">
        <Button size="sm" @click="timeline.previous()">Newer</Button>
      </div>
    </StateView>
  </section>
</template>
