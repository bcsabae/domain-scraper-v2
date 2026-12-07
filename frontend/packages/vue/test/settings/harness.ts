import { createApp, effectScope } from 'vue';
import type { RpcArgs, RpcName, RpcResult } from '@crm/core';
import { createCrm, useAction, useSession, type Crm } from '../../src';
import { stack, type Login } from '../../../core/test/integration/stack';

export interface Mounted {
  readonly crm: Crm;
  readonly run: <T>(composable: () => T) => T;
  readonly call: <R extends RpcName>(name: R, args: RpcArgs<R>) => Promise<RpcResult<R>>;
}

export async function signedInCrm(login: Login, workspaceId: string, apps: Crm[]): Promise<Mounted> {
  const { API_URL, ANON_KEY } = stack();
  const crm = createCrm({ url: API_URL, anonKey: ANON_KEY, realtime: false });
  const app = createApp({ render: () => null });
  app.use(crm);
  apps.push(crm);
  const run = <T>(composable: () => T): T => {
    const scope = effectScope();
    return app.runWithContext(() => scope.run(composable) as T);
  };
  const session = run(() => useSession());
  await session.signIn(login.email, login.password);
  session.selectWorkspace(workspaceId);
  return { crm, run, call: (name, args) => run(() => useAction(name)).run(args) };
}
