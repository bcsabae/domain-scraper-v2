import type { Role, RpcArgs, RpcName, RpcResult } from './api';
import { canCall, RPC_CATALOG } from './catalog';
import type { CrmClient } from './client';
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
  const rpc = client.supabase.rpc as unknown as (
    fn: string,
    params: object,
  ) => PromiseLike<{ data: unknown; error: unknown }>;
  return withAuthRetry(client, async () => {
    const { data, error } = await rpc.call(client.supabase, name, args as object);
    if (error) throw toCrmError(error);
    return data as RpcResult<R>;
  });
}
