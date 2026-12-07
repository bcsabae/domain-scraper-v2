import { useMutation } from '@tanstack/vue-query';
import { computed } from 'vue';
import {
  callRpc,
  canCall,
  refreshesForRpc,
  toCrmError,
  type CrmError,
  type RpcArgs,
  type RpcName,
  type RpcResult,
  type ViewName,
} from '@crm/core';
import { refreshViews } from './refresh';
import { useCrm } from './plugin';

export interface ActionOptions<R extends RpcName> {
  readonly alsoRefresh?: readonly ViewName[];
  readonly onSuccess?: (result: RpcResult<R>, args: RpcArgs<R>) => void;
  readonly onError?: (error: CrmError) => void;
}

export function useAction<R extends RpcName>(name: R, options: ActionOptions<R> = {}) {
  const crm = useCrm();
  const store = crm.useSessionStore();
  const mutation = useMutation<RpcResult<R>, CrmError, RpcArgs<R>>({
    mutationFn: async (args) => {
      try {
        return await callRpc(crm.client, name, args, store.role);
      } catch (error) {
        throw toCrmError(error);
      }
    },
    onSuccess: async (result, args) => {
      await refreshViews(crm.queryClient, store.scope, [...refreshesForRpc(name), ...(options.alsoRefresh ?? [])]);
      options.onSuccess?.(result, args);
    },
    onError: (error) => options.onError?.(error),
  });
  return {
    run: (args: RpcArgs<R>) => mutation.mutateAsync(args),
    pending: mutation.isPending,
    error: computed(() => mutation.error.value ?? null),
    allowed: computed(() => store.ready && canCall(name, store.role)),
    reset: mutation.reset,
  };
}
