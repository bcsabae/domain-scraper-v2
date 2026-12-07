<script setup lang="ts">
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-vue-next';
import Button from '../../primitives/Button.vue';

defineProps<{ index: number; count: number; name: string; disabled?: boolean }>();
const emit = defineEmits<{ move: [delta: number]; remove: [] }>();
</script>

<template>
  <div class="flex items-center gap-1">
    <Button size="icon" variant="ghost" :disabled="disabled || index === 0" :aria-label="`Move ${name} up`" @click="emit('move', -1)">
      <ArrowUp class="size-4" aria-hidden="true" />
    </Button>
    <Button size="icon" variant="ghost" :disabled="disabled || index === count - 1" :aria-label="`Move ${name} down`" @click="emit('move', 1)">
      <ArrowDown class="size-4" aria-hidden="true" />
    </Button>
    <Button size="icon" variant="ghost" :disabled="disabled" :aria-label="`Remove ${name}`" @click="emit('remove')">
      <Trash2 class="size-4" aria-hidden="true" />
    </Button>
  </div>
</template>
