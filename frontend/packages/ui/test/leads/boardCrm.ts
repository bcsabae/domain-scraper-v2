import { createCrm, type Crm } from '@crm/vue';
import type { Role } from '@crm/core';

export interface ApiCall {
  readonly kind: 'view' | 'rpc';
  readonly name: string;
  readonly url: URL;
  readonly body: Record<string, unknown>;
}

export interface ApiAnswer {
  readonly status?: number;
  readonly body?: unknown;
  readonly total?: number;
}

export type ApiHandler = (call: ApiCall) => ApiAnswer | undefined;

let instances = 0;

function respond(answer: ApiAnswer, url: URL): Response {
  const status = answer.status ?? 200;
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (answer.total !== undefined) {
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const count = Array.isArray(answer.body) ? answer.body.length : 0;
    headers.set('Content-Range', count ? `${offset}-${offset + count - 1}/${answer.total}` : `*/${answer.total}`);
  }
  return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status, headers });
}

export async function boardCrm(role: Role, handler: ApiHandler) {
  const calls: ApiCall[] = [];
  const fetchMock: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.pathname === '/auth/v1/token') {
      return respond(
        {
          body: {
            access_token: 'header.payload.signature',
            token_type: 'bearer',
            expires_in: 3600,
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            refresh_token: 'refresh',
            user: { id: 'user-1', email: 'tester@example.test', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' },
          },
        },
        url,
      );
    }
    if (url.pathname === '/rest/v1/workspaces') return respond({ body: [{ id: 'ws-1', name: 'Test', role }] }, url);
    const isRpc = url.pathname.startsWith('/rest/v1/rpc/');
    const call: ApiCall = {
      kind: isRpc ? 'rpc' : 'view',
      name: url.pathname.slice(isRpc ? '/rest/v1/rpc/'.length : '/rest/v1/'.length),
      url,
      body: isRpc ? JSON.parse(String(init?.body ?? '{}')) : {},
    };
    calls.push(call);
    return respond(handler(call) ?? (isRpc ? { status: 204 } : { body: [], total: 0 }), url);
  };
  const crm: Crm = createCrm({ url: 'http://api.test', anonKey: 'anon', fetch: fetchMock, realtime: false, storageKey: `board-test-${++instances}` });
  await crm.useSessionStore().signIn('tester@example.test', 'password-123');
  return { crm, calls, rpcCalls: () => calls.filter((c) => c.kind === 'rpc').map((c) => ({ name: c.name, body: c.body })) };
}
