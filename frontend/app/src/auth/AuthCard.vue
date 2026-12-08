<script setup lang="ts">
defineProps<{ title: string }>();
</script>

<template>
  <div class="flex min-h-screen justify-center bg-muted px-4 pt-[18vh]">
    <div class="flex h-fit w-full max-w-sm flex-col gap-4 rounded-md border border-border bg-surface p-6 shadow-sm">
      <div class="flex flex-col gap-1">
        <span class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Outreach CRM</span>
        <h1 class="text-xl font-semibold">{{ title }}</h1>
      </div>
      <slot />
    </div>
  </div>
</template>
