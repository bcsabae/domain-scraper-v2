<script setup lang="ts">
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../cn';

const badge = cva('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', {
  variants: {
    tone: {
      neutral: 'bg-muted text-muted-foreground',
      info: 'bg-info/12 text-info',
      success: 'bg-success/12 text-success',
      warning: 'bg-warning/18 text-foreground',
      danger: 'bg-danger/12 text-danger',
    },
  },
  defaultVariants: { tone: 'neutral' },
});

export type BadgeTone = NonNullable<VariantProps<typeof badge>['tone']>;

defineProps<{ tone?: BadgeTone; class?: string }>();
</script>

<template>
  <span :class="cn(badge({ tone }), $props.class)"><slot /></span>
</template>
