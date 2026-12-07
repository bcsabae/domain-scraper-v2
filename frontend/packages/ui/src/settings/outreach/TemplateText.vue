<script setup lang="ts">
import type { TemplatePart } from '@crm/vue';

defineProps<{ parts: readonly TemplatePart[]; tag?: 'p' | 'span' }>();

const isPlaceholder = (part: TemplatePart): part is Extract<TemplatePart, { placeholder: string }> => 'placeholder' in part;
const braced = (name: string) => ['{{', name, '}}'].join('');
</script>

<template>
  <component :is="tag ?? 'p'">
    <template v-for="(part, index) in parts" :key="index">
      <mark v-if="isPlaceholder(part) && part.value === null" class="rounded bg-warning/18 px-1 text-foreground" :title="`No value for ${part.placeholder}`">{{
        braced(part.placeholder)
      }}</mark>
      <template v-else>{{ isPlaceholder(part) ? part.value : part.text }}</template>
    </template>
  </component>
</template>
