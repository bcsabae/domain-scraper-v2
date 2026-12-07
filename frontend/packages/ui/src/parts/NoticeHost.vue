<script setup lang="ts">
import { X } from 'lucide-vue-next';
import { useNotices } from '@crm/vue';
import { cn } from '../cn';

const notices = useNotices();

const TONES = {
  success: 'border-success/40',
  info: 'border-info/40',
  warning: 'border-warning/60',
  danger: 'border-danger/50',
} as const;
</script>

<template>
  <div class="pointer-events-none fixed right-4 bottom-4 z-50 flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
    <div
      v-for="notice in notices.notices"
      :key="notice.id"
      :role="notice.tone === 'danger' ? 'alert' : 'status'"
      :class="cn('pointer-events-auto flex items-start gap-3 rounded-md border-l-4 border border-border bg-surface px-3 py-2 text-sm shadow-md', TONES[notice.tone])"
    >
      <p class="flex-1">{{ notice.text }}</p>
      <button v-if="notice.action" type="button" class="font-medium text-primary hover:underline" @click="notices.act(notice.id)">
        {{ notice.action.label }}
      </button>
      <button type="button" class="text-muted-foreground hover:text-foreground" aria-label="Dismiss" @click="notices.dismiss(notice.id)">
        <X class="size-4" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>
