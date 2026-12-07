<script setup lang="ts">
import { cn } from '../cn';
import { EMPTY_TEXT } from './fieldFormat';
import { TRUNCATE_CLASS } from './truncate';

defineProps<{ text: string | null | undefined; class?: string }>();
</script>

<template>
  <span v-if="text" :class="cn(TRUNCATE_CLASS, $props.class)" :title="text">{{ text }}</span>
  <span v-else class="text-muted-foreground">{{ EMPTY_TEXT }}</span>
</template>
