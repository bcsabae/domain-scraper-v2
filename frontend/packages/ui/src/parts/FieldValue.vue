<script setup lang="ts">
import { computed } from 'vue';
import { isWebUrl, type Json } from '@crm/core';
import { fieldType, type FieldDefinition } from '@crm/vue';
import { cn } from '../cn';
import { EMPTY_TEXT, formatFieldValue } from './fieldFormat';
import { TRUNCATE_CLASS } from './truncate';

const props = defineProps<{ definition: Pick<FieldDefinition, 'type'>; value: Json | undefined; locale?: string; truncate?: boolean }>();

const type = computed(() => fieldType(props.definition));
const text = computed(() => formatFieldValue(type.value, props.value, props.locale));
const href = computed(() => (type.value === 'url' && isWebUrl(props.value) ? props.value : null));
const empty = computed(() => text.value === EMPTY_TEXT);
const fitted = computed(() => (props.truncate && !empty.value ? TRUNCATE_CLASS : undefined));
const title = computed(() => (props.truncate && !empty.value ? text.value : undefined));
</script>

<template>
  <a v-if="href" :href="href" target="_blank" rel="noopener noreferrer" :title="title" :class="cn('text-primary underline-offset-2 hover:underline', fitted)">{{ text }}</a>
  <span v-else :title="title" :class="empty ? 'text-muted-foreground' : fitted">{{ text }}</span>
</template>
