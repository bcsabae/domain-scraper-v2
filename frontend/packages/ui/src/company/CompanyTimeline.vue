<script setup lang="ts">
import { ref } from 'vue';
import { timelineSummary, useAction, useTimeline, type TimelineSubject } from '@crm/vue';
import Button from '../primitives/Button.vue';
import Textarea from '../primitives/Textarea.vue';
import StateView from '../parts/StateView.vue';
import { formatWhen } from '../outreach/messageStatus';

const props = withDefaults(defineProps<{ id: string | null | undefined; subject?: TimelineSubject; pageSize?: number }>(), {
  subject: 'company_id',
  pageSize: 30,
});

const timeline = useTimeline(() => props.subject, () => props.id, { pageSize: () => props.pageSize });
const addNote = useAction('add_note');
const text = ref('');

const ACTORS: Readonly<Record<string, string>> = { user: 'You or a teammate', enricher: 'Automatic', system: 'Schedule' };

async function submit() {
  const id = props.id;
  if (!id || !text.value.trim()) return;
  try {
    await addNote.run({ p_subject: { [props.subject]: id }, p_text: text.value.trim() });
    text.value = '';
  } catch {
    return;
  }
}
</script>

<template>
  <section class="flex flex-col gap-3" aria-label="Timeline">
    <form v-if="addNote.allowed.value" class="flex flex-col gap-2" @submit.prevent="submit">
      <Textarea v-model="text" :rows="2" aria-label="Note" placeholder="Write a note…" />
      <div class="flex items-center gap-2">
        <Button type="submit" size="sm" variant="primary" :disabled="!text.trim() || !id" :pending="addNote.pending.value">Add note</Button>
        <span v-if="addNote.error.value" class="text-xs text-danger" role="alert">{{ addNote.error.value.userMessage }}</span>
      </div>
    </form>
    <StateView :loading="timeline.isLoading.value" :error="timeline.error.value" :empty="timeline.rows.value.length === 0" empty-text="Nothing has happened here yet." @retry="timeline.refetch()">
      <ol class="flex flex-col gap-2">
        <li v-for="entry in timeline.rows.value" :key="entry.id" :class="['flex flex-col rounded-md px-3 py-2 text-sm', entry.type === 'note' ? 'border border-border bg-surface' : 'bg-muted']">
          <span :class="entry.type === 'note' ? 'whitespace-pre-wrap' : ''">{{ timelineSummary(entry) }}</span>
          <span class="text-xs text-muted-foreground">{{ [entry.type === 'note' ? 'Note' : null, ACTORS[entry.actor_kind] ?? entry.actor_kind, formatWhen(entry.created_at)].filter(Boolean).join(' · ') }}</span>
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
