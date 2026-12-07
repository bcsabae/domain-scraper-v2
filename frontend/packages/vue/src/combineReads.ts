import { computed, type Ref } from 'vue';
import type { CrmError } from '@crm/core';

export interface Read {
  readonly isLoading: Readonly<Ref<boolean>>;
  readonly error: Readonly<Ref<CrmError | null>>;
  readonly refetch: () => Promise<unknown>;
}

export function combineReads(...reads: readonly Read[]) {
  return {
    isLoading: computed(() => reads.some((read) => read.isLoading.value)),
    error: computed(() => reads.map((read) => read.error.value).find((error) => error !== null) ?? null),
    refetch: () => Promise.all(reads.map((read) => read.refetch())).then(() => undefined),
  };
}
