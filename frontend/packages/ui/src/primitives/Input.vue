<script setup lang="ts">
import { cn } from '../cn';

const model = defineModel<string>({ default: '' });
defineProps<{ type?: string; class?: string; invalid?: boolean }>();
</script>

<template>
  <input
    v-model="model"
    :type="type ?? 'text'"
    :aria-invalid="invalid || undefined"
    :class="cn('h-9 w-full rounded-md border border-border bg-surface px-3 text-sm placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-primary aria-invalid:border-danger', $props.class)"
  />
</template>
