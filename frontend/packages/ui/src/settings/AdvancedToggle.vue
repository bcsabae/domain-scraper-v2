<script setup lang="ts">
const model = defineModel<boolean>({ required: true });
defineProps<{ label: string }>();
</script>

<template>
  <label class="flex items-center gap-2 text-xs text-muted-foreground">
    <input v-model="model" type="checkbox" />
    <span>{{ label }}</span>
  </label>
</template>
