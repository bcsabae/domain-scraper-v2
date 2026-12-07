import { useMutation } from '@tanstack/vue-query';
import { computed, ref } from 'vue';
import { callRpc, canCall, refreshesForRpc, toCrmError, type CrmError, type RpcArgs, type RpcName } from '@crm/core';
import { useCrm } from '../plugin';
import { refreshViews } from '../refresh';

export interface BulkFailure<R extends RpcName> {
  readonly args: RpcArgs<R>;
  readonly error: CrmError;
}

export interface BulkResult<R extends RpcName> {
  readonly done: number;
  readonly failed: readonly BulkFailure<R>[];
}

const STOPS_THE_LOOP: ReadonlySet<string> = new Set(['auth', 'forbidden', 'network']);

export function useBulkAction<R extends RpcName>(name: R) {
  const crm = useCrm();
  const store = crm.useSessionStore();
  const processed = ref(0);
  const total = ref(0);
  const mutation = useMutation<BulkResult<R>, CrmError, readonly RpcArgs<R>[]>({
    mutationFn: async (list) => {
      processed.value = 0;
      total.value = list.length;
      const failed: BulkFailure<R>[] = [];
      for (const args of list) {
        try {
          await callRpc(crm.client, name, args, store.role);
        } catch (caught) {
          const error = toCrmError(caught);
          if (STOPS_THE_LOOP.has(error.kind)) throw error;
          failed.push({ args, error });
        }
        processed.value += 1;
      }
      return { done: list.length - failed.length, failed };
    },
    onSettled: () => refreshViews(crm.queryClient, store.scope, refreshesForRpc(name)),
  });
  return {
    run: (list: readonly RpcArgs<R>[]) => mutation.mutateAsync(list),
    pending: mutation.isPending,
    processed,
    total,
    result: computed(() => mutation.data.value ?? null),
    error: computed(() => mutation.error.value ?? null),
    allowed: computed(() => store.ready && canCall(name, store.role)),
    reset: mutation.reset,
  };
}
