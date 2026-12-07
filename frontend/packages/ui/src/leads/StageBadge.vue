<script setup lang="ts">
import { computed } from 'vue';
import { Sparkles } from 'lucide-vue-next';
import Badge from '../primitives/Badge.vue';
import { stageTone } from './stageTone';

const props = defineProps<{ label: string; kind: string; automatic?: boolean }>();

const tone = computed(() => stageTone(props.kind, props.automatic ?? false));
</script>

<template>
  <Badge :tone="tone" :title="automatic ? 'Sorted by the rules' : undefined">
    <Sparkles v-if="automatic" class="size-3" aria-label="Sorted by the rules" />
    {{ label }}
  </Badge>
</template>
