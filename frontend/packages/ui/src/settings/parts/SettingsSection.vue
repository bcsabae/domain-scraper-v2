<script setup lang="ts">
defineProps<{ title: string; description?: string }>();
</script>

<template>
  <section class="flex flex-col gap-4 rounded-md border border-border bg-surface p-5">
    <header class="flex items-start justify-between gap-4">
      <div>
        <h3 class="text-base font-semibold">{{ title }}</h3>
        <p v-if="description" class="mt-1 text-sm text-muted-foreground">{{ description }}</p>
      </div>
      <slot name="actions" />
    </header>
    <slot />
  </section>
</template>
