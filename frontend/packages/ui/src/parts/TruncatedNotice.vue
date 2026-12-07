<script setup lang="ts">
import { formatNumber } from './format';

defineProps<{ shown: number; total: number | null; noun: string }>();
</script>

<template>
  <p class="rounded-md bg-warning/18 px-2 py-1 text-xs" role="status">
    Showing the first {{ formatNumber(shown) }} of {{ formatNumber(total) ?? 'more' }} {{ noun }}.
  </p>
</template>
