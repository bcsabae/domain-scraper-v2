<script setup lang="ts">
import { cn } from '../cn';

const model = defineModel<string>({ default: '' });
defineProps<{ class?: string; rows?: number }>();
</script>

<template>
  <textarea
    v-model="model"
    :rows="rows ?? 3"
    :class="cn('w-full rounded-md border border-border bg-surface px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-primary', $props.class)"
  />
</template>
