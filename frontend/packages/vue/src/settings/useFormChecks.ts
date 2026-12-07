import { computed, ref, watch, type Ref } from 'vue';

export function useProblemFlags() {
  const flags = ref<Record<string, boolean>>({});
  return {
    report: (key: string) => (problems: readonly unknown[]) => {
      flags.value = { ...flags.value, [key]: problems.length > 0 };
    },
    any: computed(() => Object.values(flags.value).some(Boolean)),
  };
}

export function useSavedNotice(dirty: Ref<boolean>) {
  const saved = ref(false);
  watch(dirty, (isDirty) => {
    if (isDirty) saved.value = false;
  });
  return { saved, markSaved: () => (saved.value = true) };
}
