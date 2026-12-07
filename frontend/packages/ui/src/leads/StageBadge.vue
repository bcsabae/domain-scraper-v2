<script setup lang="ts">
import { computed } from 'vue';
import { Sparkles } from 'lucide-vue-next';
import Badge from '../primitives/Badge.vue';
import { stageTone } from './stageTone';

const props = defineProps<{ label: string; kind: string; automatic?: boolean }>();

const tone = computed(() => stageTone(props.kind));
const AUTOMATIC = 'Sorted by the rules';
</script>

<template>
  <Badge :tone="tone" :title="automatic ? AUTOMATIC : undefined">
    {{ label }}
    <Sparkles v-if="automatic" class="size-2.5 opacity-60" :aria-label="AUTOMATIC" />
  </Badge>
</template>
