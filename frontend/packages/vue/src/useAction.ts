import { useMutation } from '@tanstack/vue-query';
import { computed } from 'vue';
import type { CrmError, RpcArgs, RpcName, RpcResult, ViewName } from '@crm/core';
import { useRpcRunner } from './rpcRunner';

export interface ActionOptions<R extends RpcName> {
  readonly alsoRefresh?: readonly ViewName[];
  readonly onSuccess?: (result: RpcResult<R>, args: RpcArgs<R>) => void;
  readonly onError?: (error: CrmError) => void;
}

export function useAction<R extends RpcName>(name: R, options: ActionOptions<R> = {}) {
  const runner = useRpcRunner(name, options.alsoRefresh);
  const mutation = useMutation<RpcResult<R>, CrmError, RpcArgs<R>>({
    mutationFn: runner.call,
    onSuccess: async (result, args) => {
      await runner.refresh();
      options.onSuccess?.(result, args);
    },
    onError: (error) => options.onError?.(error),
  });
  const run = (args: RpcArgs<R>) => mutation.mutateAsync(args);
  return {
    run,
    trigger: (args: RpcArgs<R>): Promise<RpcResult<R> | null> => run(args).catch(() => null),
    pending: mutation.isPending,
    error: computed(() => mutation.error.value ?? null),
    allowed: runner.allowed,
    reset: mutation.reset,
  };
}
