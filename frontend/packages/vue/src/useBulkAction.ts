import { useMutation } from '@tanstack/vue-query';
import { computed, ref } from 'vue';
import { CrmError, toCrmError, type RpcArgs, type RpcName, type RpcResult } from '@crm/core';
import { useRpcRunner } from './rpcRunner';

export interface BulkFailure<R extends RpcName> {
  readonly args: RpcArgs<R>;
  readonly error: CrmError;
}

export interface BulkSuccess<R extends RpcName> {
  readonly args: RpcArgs<R>;
  readonly result: RpcResult<R>;
}

export interface BulkResult<R extends RpcName> {
  readonly done: number;
  readonly succeeded: readonly BulkSuccess<R>[];
  readonly failed: readonly BulkFailure<R>[];
  readonly stoppedBy: CrmError | null;
}

const STOPS_THE_LOOP: ReadonlySet<string> = new Set(['auth', 'forbidden', 'network']);

export function useBulkAction<R extends RpcName>(name: R) {
  const runner = useRpcRunner(name);
  const processed = ref(0);
  const total = ref(0);
  const mutation = useMutation<BulkResult<R>, CrmError, readonly RpcArgs<R>[]>({
    mutationFn: async (list) => {
      processed.value = 0;
      total.value = list.length;
      const failed: BulkFailure<R>[] = [];
      const succeeded: BulkSuccess<R>[] = [];
      const store = runner.crm.useSessionStore();
      const scope = store.scope;
      let done = 0;
      for (const args of list) {
        if (store.scope !== scope) return { done, succeeded, failed, stoppedBy: new CrmError('invalid', 'client', 'workspace_changed') };
        try {
          succeeded.push({ args, result: await runner.call(args) });
          done += 1;
        } catch (caught) {
          const error = toCrmError(caught);
          if (STOPS_THE_LOOP.has(error.kind)) {
            void runner.crm.session.handleError(error);
            return { done, succeeded, failed, stoppedBy: error };
          }
          failed.push({ args, error });
        }
        processed.value += 1;
      }
      return { done, succeeded, failed, stoppedBy: null };
    },
    onSettled: () => runner.refresh(),
  });
  return {
    run: (list: readonly RpcArgs<R>[]) => mutation.mutateAsync(list),
    pending: mutation.isPending,
    processed,
    total,
    result: computed(() => mutation.data.value ?? null),
    error: computed(() => mutation.error.value ?? null),
    allowed: runner.allowed,
    reset: mutation.reset,
  };
}
