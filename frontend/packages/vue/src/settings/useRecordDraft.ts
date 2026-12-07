import { computed, ref, toValue, type MaybeRefOrGetter } from 'vue';
import { useDraft } from '../useDraft';

export function useRecordDraft<R extends { readonly id: string }, D>(rows: MaybeRefOrGetter<readonly R[]>, toDraft: (row: R | null) => D) {
  const selectedId = ref<string | null>(null);
  const selected = computed(() => toValue(rows).find((row) => row.id === selectedId.value) ?? null);
  return { selectedId, selected, ...useDraft(selected, toDraft, { identity: selectedId }) };
}
