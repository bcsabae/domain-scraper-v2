import { computed, ref, shallowRef } from 'vue';

export interface UnsavedSource {
  readonly hasChanges: () => boolean;
  readonly save: () => Promise<boolean>;
  readonly discard: () => void;
}

export function useUnsavedGuard(source: UnsavedSource) {
  const waiting = shallowRef<(() => void) | null>(null);
  const saving = ref(false);

  const guard = (action: () => void) => {
    if (source.hasChanges()) waiting.value = action;
    else action();
  };

  const proceed = () => {
    const action = waiting.value;
    waiting.value = null;
    action?.();
  };

  const saveAndContinue = async () => {
    saving.value = true;
    try {
      if (await source.save()) proceed();
    } finally {
      saving.value = false;
    }
  };

  const discardAndContinue = () => {
    source.discard();
    proceed();
  };

  const cancel = () => {
    waiting.value = null;
  };

  return { open: computed(() => waiting.value !== null), saving, guard, saveAndContinue, discardAndContinue, cancel };
}
