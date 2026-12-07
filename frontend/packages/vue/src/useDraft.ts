import { computed, ref, toValue, watch, type MaybeRefOrGetter, type Ref } from 'vue';

const snapshot = (value: unknown) => JSON.stringify(value);

export type Rebase<D> = (draft: D, previous: D, next: D) => D;

export interface DraftOptions<D> {
  readonly identity?: MaybeRefOrGetter<unknown>;
  readonly rebase?: Rebase<D>;
}

const replaceWhenUntouched = <D>(draft: D, previous: D, next: D): D => (snapshot(draft) === snapshot(previous) ? next : draft);

export function useDraft<S, D>(source: MaybeRefOrGetter<S>, toDraft: (source: S) => D, options: DraftOptions<D> = {}) {
  const rebase = options.rebase ?? replaceWhenUntouched;
  const draft = ref(toDraft(toValue(source))) as Ref<D>;
  const baseline = computed(() => toDraft(toValue(source)));
  const reset = () => {
    draft.value = toDraft(toValue(source));
  };
  watch([() => toValue(options.identity), baseline], ([id, next], [previousId, previous]) => {
    if (id !== previousId) reset();
    else if (snapshot(next) !== snapshot(previous)) draft.value = rebase(draft.value, previous, toDraft(toValue(source)));
  });
  return { draft, baseline, dirty: computed(() => snapshot(draft.value) !== snapshot(baseline.value)), reset };
}
