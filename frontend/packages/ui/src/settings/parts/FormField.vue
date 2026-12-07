<script setup lang="ts">
withDefaults(defineProps<{ label: string; error?: string | null; hint?: string | null; optional?: boolean; tag?: 'label' | 'div' }>(), {
  error: null,
  hint: null,
  optional: false,
  tag: 'label',
});
</script>

<template>
  <div class="flex flex-col gap-1 text-sm">
    <component :is="tag" class="flex flex-col gap-1">
      <span class="font-medium">{{ label }}<span v-if="optional" class="font-normal text-muted-foreground"> (optional)</span></span>
      <slot />
    </component>
    <span v-if="hint && !error" class="text-xs text-muted-foreground">{{ hint }}</span>
    <span v-if="error" class="text-xs text-danger" role="alert">{{ error }}</span>
  </div>
</template>
