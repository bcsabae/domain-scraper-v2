<script setup lang="ts">
import { computed } from 'vue';
import { RotateCw } from 'lucide-vue-next';
import Badge from '../primitives/Badge.vue';
import Spinner from '../primitives/Spinner.vue';
import { statusLook } from './statusTone';

const props = defineProps<{ status: string | null | undefined; label?: string; error?: string | null; retryable?: boolean; retrying?: boolean }>();
const emit = defineEmits<{ retry: [] }>();

const look = computed(() => statusLook(props.status));
const canRetry = computed(() => props.retryable && (look.value.failed || props.status === 'empty' || !props.status));
</script>

<template>
  <span class="inline-flex items-center gap-1">
    <Badge :tone="look.tone" :title="error ?? undefined">
      <Spinner v-if="look.busy" class="size-3" />
      <span v-if="label" class="font-normal">{{ label }}:</span>
      {{ look.label }}
    </Badge>
    <button
      v-if="canRetry"
      type="button"
      class="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-50"
      :disabled="retrying"
      :aria-label="label ? `Retry ${label}` : 'Retry'"
      @click="emit('retry')"
    >
      <Spinner v-if="retrying" class="size-3" />
      <RotateCw v-else class="size-3" aria-hidden="true" />
    </button>
  </span>
</template>
