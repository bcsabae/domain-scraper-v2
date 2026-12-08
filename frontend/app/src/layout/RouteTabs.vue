<script setup lang="ts">
import type { RouteTab } from './navigation';

defineProps<{ tabs: readonly RouteTab[]; label: string }>();
</script>

<template>
  <nav :aria-label="label" class="flex flex-wrap gap-1 border-b border-border">
    <RouterLink v-for="tab in tabs" v-slot="{ href, navigate, isActive }" :key="tab.label" :to="tab.to" custom>
      <a
        :href="href"
        class="-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2 text-sm"
        :class="isActive ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'"
        :aria-current="isActive ? 'page' : undefined"
        @click="navigate"
      >
        {{ tab.label }}
      </a>
    </RouterLink>
  </nav>
</template>
