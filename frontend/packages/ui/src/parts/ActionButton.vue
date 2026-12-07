<script setup lang="ts" generic="R extends RpcName">
import { computed, ref } from 'vue';
import type { CrmError, RpcArgs, RpcName, RpcResult } from '@crm/core';
import { useAction } from '@crm/vue';
import Button from '../primitives/Button.vue';
import ConfirmDialog from './ConfirmDialog.vue';
import ReasonDialog from './ReasonDialog.vue';

export interface ConfirmSpec {
  readonly title: string;
  readonly text?: string;
  readonly confirmLabel?: string;
  readonly destructive?: boolean;
}

export interface ReasonSpec {
  readonly arg: string;
  readonly title: string;
  readonly label?: string;
  readonly required?: boolean;
  readonly choices?: readonly string[];
  readonly submitLabel?: string;
}

const props = withDefaults(
  defineProps<{
    action: R;
    args: RpcArgs<R> | (() => RpcArgs<R>);
    confirm?: ConfirmSpec;
    reason?: ReasonSpec;
    variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
    size?: 'sm' | 'md' | 'icon';
    disabled?: boolean;
    whenNotAllowed?: 'hide' | 'disable';
  }>(),
  { variant: 'secondary', size: 'md', disabled: false, whenNotAllowed: 'hide' },
);

const emit = defineEmits<{ done: [result: RpcResult<R>]; failed: [error: CrmError] }>();

const action = useAction(props.action);
const confirmOpen = ref(false);
const reasonOpen = ref(false);

const visible = computed(() => action.allowed.value || props.whenNotAllowed === 'disable');

function currentArgs(): RpcArgs<R> {
  return typeof props.args === 'function' ? (props.args as () => RpcArgs<R>)() : props.args;
}

async function run(extra: Record<string, unknown> = {}) {
  try {
    const result = await action.run({ ...currentArgs(), ...extra } as RpcArgs<R>);
    confirmOpen.value = false;
    reasonOpen.value = false;
    emit('done', result);
  } catch (error) {
    emit('failed', error as CrmError);
  }
}

function start() {
  action.reset();
  if (props.reason) reasonOpen.value = true;
  else if (props.confirm) confirmOpen.value = true;
  else void run();
}

function submitReason(reason: string | null) {
  if (!props.reason) return;
  void run(reason === null ? {} : { [props.reason.arg]: reason });
}
</script>

<template>
  <span v-if="visible" class="inline-flex flex-col gap-1">
    <Button
      :variant="variant"
      :size="size"
      :disabled="disabled || !action.allowed.value"
      :pending="action.pending.value && !confirmOpen && !reasonOpen"
      @click="start"
    >
      <slot />
    </Button>
    <span v-if="action.error.value && !confirmOpen && !reasonOpen" class="text-xs text-danger" role="alert">{{ action.error.value.userMessage }}</span>
    <ConfirmDialog
      v-if="confirm"
      v-model:open="confirmOpen"
      :title="confirm.title"
      :text="confirm.text"
      :confirm-label="confirm.confirmLabel"
      :destructive="confirm.destructive"
      :pending="action.pending.value"
      @confirm="run()"
    >
      <p v-if="action.error.value" class="text-sm text-danger" role="alert">{{ action.error.value.userMessage }}</p>
    </ConfirmDialog>
    <ReasonDialog
      v-if="reason"
      v-model:open="reasonOpen"
      :title="reason.title"
      :label="reason.label"
      :required="reason.required"
      :choices="reason.choices"
      :submit-label="reason.submitLabel"
      :pending="action.pending.value"
      @submit="submitReason"
    />
    <p v-if="reason && reasonOpen && action.error.value" class="sr-only" role="alert">{{ action.error.value.userMessage }}</p>
  </span>
</template>
