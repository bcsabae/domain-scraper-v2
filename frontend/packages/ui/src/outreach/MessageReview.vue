<script setup lang="ts">
import { ref } from 'vue';
import { MESSAGE_STATES, type MessageState } from '@crm/vue';
import { MESSAGE_STATE_LABELS } from './messageStatus';
import MessageList from './MessageList.vue';
import MessageView from './MessageView.vue';

const props = withDefaults(defineProps<{ campaignId?: string | null; initialState?: MessageState; now?: () => Date }>(), {
  campaignId: null,
  initialState: 'drafts',
});

const state = ref<MessageState>(props.initialState);
const selected = ref<string | null>(null);
</script>

<template>
  <section class="flex flex-col gap-3" aria-label="Message review">
    <div class="flex flex-wrap gap-1" role="tablist" aria-label="Message states">
      <button
        v-for="tab in MESSAGE_STATES"
        :key="tab"
        type="button"
        role="tab"
        :aria-selected="tab === state"
        class="rounded-md px-3 py-1.5 text-sm hover:bg-muted aria-selected:bg-primary aria-selected:text-primary-foreground"
        @click="state = tab"
      >{{ MESSAGE_STATE_LABELS[tab] }}</button>
    </div>
    <div class="grid grid-cols-[minmax(16rem,22rem)_1fr] gap-4">
      <MessageList v-model:selected="selected" :state="state" :campaign-id="campaignId" />
      <MessageView :message-id="selected" :now="now" />
    </div>
  </section>
</template>
