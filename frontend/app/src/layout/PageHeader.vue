<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next';
import type { BackLink } from './navigation';

defineProps<{ title: string; description?: string; back?: BackLink }>();
</script>

<template>
  <header class="mb-6 flex flex-wrap items-end gap-4">
    <div class="flex min-w-0 flex-col gap-1">
      <RouterLink v-if="back" :to="back.to" class="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground hover:underline">
        <ArrowLeft class="size-3.5" aria-hidden="true" />{{ back.label }}
      </RouterLink>
      <div v-if="title" class="flex flex-wrap items-center gap-2">
        <h1 class="text-xl font-semibold">{{ title }}</h1>
        <slot name="badge" />
      </div>
      <p v-if="description" class="text-sm text-muted-foreground">{{ description }}</p>
    </div>
    <div v-if="$slots.actions" class="ml-auto flex flex-wrap items-center gap-2">
      <slot name="actions" />
    </div>
  </header>
</template>
