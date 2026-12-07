<script setup lang="ts" generic="K extends string | null">
import { cn } from '../cn';

export interface TabItem<T> {
  readonly key: T;
  readonly label: string;
  readonly count?: number | null;
}

const model = defineModel<K>({ required: true });
defineProps<{ tabs: readonly TabItem<K>[]; label?: string }>();
</script>

<template>
  <div role="tablist" :aria-label="label" class="flex flex-wrap gap-1 border-b border-border">
    <button
      v-for="tab in tabs"
      :key="tab.key ?? ''"
      type="button"
      role="tab"
      :aria-selected="model === tab.key"
      :class="cn('-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2 text-sm', model === tab.key ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')"
      @click="model = tab.key"
    >
      {{ tab.label }}
      <span v-if="tab.count !== undefined && tab.count !== null" class="rounded-full bg-muted px-2 text-xs tabular-nums">{{ tab.count }}</span>
    </button>
  </div>
</template>
