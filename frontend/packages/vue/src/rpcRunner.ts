import { computed } from 'vue';
import { callRpc, canCall, refreshesForRpc, toCrmError, type RpcArgs, type RpcName, type RpcResult, type ViewName } from '@crm/core';
import { useCrm } from './plugin';
import { refreshViews } from './refresh';

export function useRpcRunner<R extends RpcName>(name: R, alsoRefresh: readonly ViewName[] = []) {
  const crm = useCrm();
  const store = crm.useSessionStore();
  return {
    crm,
    call: async (args: RpcArgs<R>): Promise<RpcResult<R>> => {
      try {
        return await callRpc(crm.client, name, args, store.role);
      } catch (error) {
        throw toCrmError(error);
      }
    },
    refresh: () => refreshViews(crm.queryClient, store.scope, [...refreshesForRpc(name), ...alsoRefresh]),
    allowed: computed(() => store.ready && canCall(name, store.role)),
  };
}
