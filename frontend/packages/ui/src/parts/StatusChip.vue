<script setup lang="ts">
import { computed } from 'vue';
import { RotateCw } from 'lucide-vue-next';
import Badge from '../primitives/Badge.vue';
import Spinner from '../primitives/Spinner.vue';
import { statusLook } from './statusTone';

const props = withDefaults(
  defineProps<{
    status: string | null | undefined;
    label?: string;
    showLabel?: boolean;
    error?: string | null;
    detail?: string | null;
    retryable?: boolean;
    retrying?: boolean;
  }>(),
  { label: undefined, showLabel: true, error: null, detail: null },
);
const emit = defineEmits<{ retry: [] }>();

const look = computed(() => statusLook(props.status));
const retryText = computed(() => (props.label ? `Retry ${props.label}` : 'Retry'));
const canRetry = computed(() => props.retryable && (look.value.failed || props.status === 'empty' || !props.status));
</script>

<template>
  <span class="inline-flex flex-col items-start gap-0.5">
    <span class="inline-flex items-center gap-1">
      <Badge :tone="look.tone" :title="error ?? (label ? `${label}: ${look.label}` : undefined)">
        <Spinner v-if="look.busy" class="size-3" />
        <span v-if="label && showLabel" class="max-w-32 truncate font-normal">{{ label }}:</span>
        {{ look.label }}
      </Badge>
      <button
        v-if="canRetry"
        type="button"
        class="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-50"
        :disabled="retrying"
        :aria-label="retryText"
        :title="retryText"
        @click="emit('retry')"
      >
        <Spinner v-if="retrying" class="size-3" />
        <RotateCw v-else class="size-3" aria-hidden="true" />
      </button>
    </span>
    <span v-if="detail && look.failed" class="max-w-64 truncate text-xs text-danger" :title="detail">{{ detail }}</span>
  </span>
</template>
