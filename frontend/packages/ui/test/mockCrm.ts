import { createCrm, type Crm } from '@crm/vue';
import type { Role } from '@crm/core';

export interface RpcCall {
  readonly name: string;
  readonly body: Record<string, unknown>;
}

export type RpcAnswer = { status: number; body: unknown };

export type RpcHandler = (call: RpcCall) => RpcAnswer | Promise<RpcAnswer>;

export type RestHandler = (url: URL, init?: RequestInit) => { status: number; body: unknown } | undefined;

const json = (status: number, body: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let instances = 0;

export async function mockCrm(role: Role, handler: RpcHandler = () => ({ status: 204, body: undefined }), rest: RestHandler = () => undefined) {
  const calls: RpcCall[] = [];
  const fetchMock: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.pathname === '/auth/v1/token') {
      return json(200, {
        access_token: 'header.payload.signature',
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: 'refresh',
        user: { id: 'user-1', email: 'tester@example.test', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' },
      });
    }
    if (url.pathname === '/rest/v1/workspaces') return json(200, [{ id: 'ws-1', name: 'Test', role }]);
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const call = { name: url.pathname.slice('/rest/v1/rpc/'.length), body: JSON.parse(String(init?.body ?? '{}')) };
      calls.push(call);
      const answer = await handler(call);
      return json(answer.status, answer.body);
    }
    const answer = rest(url, init);
    return answer ? json(answer.status, answer.body) : json(200, []);
  };
  const crm: Crm = createCrm({ url: 'http://api.test', anonKey: 'anon', fetch: fetchMock, realtime: false, storageKey: `test-${++instances}` });
  const session = crm.useSessionStore();
  await session.signIn('tester@example.test', 'password-123');
  return { crm, calls };
}
