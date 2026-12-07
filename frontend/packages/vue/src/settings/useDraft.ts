import { computed, ref, toValue, watch, type MaybeRefOrGetter, type Ref } from 'vue';

const snapshot = (value: unknown) => JSON.stringify(value);

export function useDraft<S, D>(source: MaybeRefOrGetter<S>, toDraft: (source: S) => D, identity: MaybeRefOrGetter<unknown> = null) {
  const draft = ref(toDraft(toValue(source))) as Ref<D>;
  const baseline = computed(() => snapshot(toDraft(toValue(source))));
  const reset = () => {
    draft.value = toDraft(toValue(source));
  };
  watch([() => toValue(identity), baseline], ([id], [previousId, previous]) => {
    if (id !== previousId || snapshot(draft.value) === previous) reset();
  });
  return { draft, dirty: computed(() => snapshot(draft.value) !== baseline.value), reset };
}
