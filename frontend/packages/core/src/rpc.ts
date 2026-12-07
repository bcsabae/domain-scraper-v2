import type { Role, RpcArgs, RpcName, RpcResult } from './api';
import { canCall, RPC_CATALOG } from './catalog';
import { forWorkspace, type CrmClient } from './client';
import { withAuthRetry } from './authRetry';
import { CrmError, toCrmError } from './errors';

export async function callRpc<R extends RpcName>(
  client: CrmClient,
  name: R,
  args: RpcArgs<R>,
  role: Role | null,
): Promise<RpcResult<R>> {
  const { access } = RPC_CATALOG[name];
  if (access === 'worker' || access === 'service') throw new CrmError('forbidden', 'client', 'call_not_allowed', name);
  if (role === null) throw new CrmError('invalid', 'client', 'workspace_ambiguous', name);
  if (!canCall(name, role)) throw new CrmError('forbidden', '42501', 'forbidden', name);
  type RpcBuilder = PromiseLike<{ data: unknown; error: unknown }> & { setHeader(name: string, value: string): RpcBuilder };
  const rpc = client.supabase.rpc as unknown as (fn: string, params: object) => RpcBuilder;
  return withAuthRetry(client, async (workspaceId) => {
    const { data, error } = await forWorkspace(rpc.call(client.supabase, name, args as object), workspaceId);
    if (error) throw toCrmError(error);
    return data as RpcResult<R>;
  });
}
