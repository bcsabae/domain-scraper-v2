<script setup lang="ts">
import { watch } from 'vue';
import { useNotices, useSettingsScope } from '@crm/vue';
import Badge from '../primitives/Badge.vue';

const props = defineProps<{ title: string; description?: string }>();

const scope = useSettingsScope(() => props.title);
const notices = useNotices();
watch(scope.saved, (saved) => {
  if (saved) notices.show({ text: `${props.title} saved.` });
});
</script>

<template>
  <section class="flex flex-col gap-4 rounded-md border border-border bg-surface p-5" :aria-label="title">
    <header class="flex items-start justify-between gap-4">
      <div>
        <h3 class="flex items-center gap-2 text-base font-semibold">
          {{ title }}
          <Badge v-if="scope.dirty.value" tone="warning">Unsaved changes</Badge>
        </h3>
        <p v-if="description" class="mt-1 text-sm text-muted-foreground">{{ description }}</p>
      </div>
      <slot name="actions" />
    </header>
    <slot />
  </section>
</template>
