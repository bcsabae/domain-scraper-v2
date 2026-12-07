<script setup lang="ts">
import { computed, ref } from 'vue';
import { MESSAGE_STATES, useMessageCounts, type MessageState } from '@crm/vue';
import Tabs from '../primitives/Tabs.vue';
import { MESSAGE_STATE_LABELS } from './messageStatus';
import MessageList from './MessageList.vue';
import MessageView from './MessageView.vue';

const props = withDefaults(defineProps<{ campaignId?: string | null; initialState?: MessageState; now?: () => Date }>(), {
  campaignId: null,
  initialState: 'drafts',
});

const state = ref<MessageState>(props.initialState);
const selected = ref<string | null>(null);
const counts = useMessageCounts(() => props.campaignId);
const tabs = computed(() => MESSAGE_STATES.map((key) => ({ key, label: MESSAGE_STATE_LABELS[key], count: counts.counts.value?.[key] ?? null })));
</script>

<template>
  <section class="flex flex-col gap-3" aria-label="Message review">
    <Tabs v-model="state" :tabs="tabs" label="Message states" />
    <div :class="selected ? 'grid grid-cols-[minmax(16rem,22rem)_1fr] gap-4' : 'flex flex-col'">
      <MessageList v-model:selected="selected" :state="state" :campaign-id="campaignId" />
      <MessageView v-if="selected" :message-id="selected" :now="now" />
    </div>
  </section>
</template>
