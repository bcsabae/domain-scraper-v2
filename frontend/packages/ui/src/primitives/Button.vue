<script lang="ts">
import { cva, type VariantProps } from 'class-variance-authority';
import { computed } from 'vue';
import { cn } from '../cn';
import Spinner from './Spinner.vue';

export const buttonClasses = cva(
  'inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-primary-foreground hover:bg-primary/90',
        secondary: 'border border-border bg-surface hover:bg-muted',
        danger: 'bg-danger text-danger-foreground hover:bg-danger/90',
        ghost: 'hover:bg-muted',
      },
      size: { sm: 'h-8 px-3', md: 'h-9 px-4', icon: 'h-8 w-8' },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

export type ButtonVariants = VariantProps<typeof buttonClasses>;
</script>

<script setup lang="ts">

const props = withDefaults(
  defineProps<{
    variant?: ButtonVariants['variant'];
    size?: ButtonVariants['size'];
    type?: 'button' | 'submit';
    disabled?: boolean;
    pending?: boolean;
    class?: string;
  }>(),
  { variant: 'secondary', size: 'md', type: 'button', disabled: false, pending: false, class: '' },
);

const classes = computed(() => cn(buttonClasses({ variant: props.variant, size: props.size }), props.class));
</script>

<template>
  <button :type="type" :class="classes" :disabled="disabled || pending" :aria-busy="pending || undefined">
    <Spinner v-if="pending" class="size-4" />
    <slot />
  </button>
</template>
