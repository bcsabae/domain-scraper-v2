<script setup lang="ts">
import { computed } from 'vue';
import type { Json } from '@crm/core';
import { fieldType, type FieldDefinition } from '@crm/vue';
import { EMPTY_TEXT, formatFieldValue } from './fieldFormat';

const props = defineProps<{ definition: Pick<FieldDefinition, 'type'>; value: Json | undefined; locale?: string }>();

const type = computed(() => fieldType(props.definition));
const text = computed(() => formatFieldValue(type.value, props.value, props.locale));
const href = computed(() => (type.value === 'url' && typeof props.value === 'string' && /^https?:\/\//i.test(props.value) ? props.value : null));
</script>

<template>
  <a v-if="href" :href="href" target="_blank" rel="noopener noreferrer" class="text-primary underline-offset-2 hover:underline">{{ text }}</a>
  <span v-else :class="text === EMPTY_TEXT ? 'text-muted-foreground' : undefined">{{ text }}</span>
</template>
