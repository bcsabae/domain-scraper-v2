import { createCrm, type Crm } from '@crm/vue';
import type { Role } from '@crm/core';

export interface ApiCall {
  readonly kind: 'view' | 'rpc' | 'other';
  readonly name: string;
  readonly url: URL;
  readonly body: Record<string, unknown>;
  readonly init?: RequestInit;
}

export interface RpcCall {
  readonly name: string;
  readonly body: Record<string, unknown>;
}

export interface Answer {
  readonly status?: number;
  readonly body?: unknown;
  readonly total?: number;
}

export type Answering = (call: ApiCall) => Answer | undefined | Promise<Answer | undefined>;

export type RpcHandler = Answering;

export type ViewRows = Readonly<Record<string, readonly Record<string, unknown>[]>>;

export type RestHandler = Answering | ViewRows;

const REST = '/rest/v1/';
const RPC = `${REST}rpc/`;

const TOKEN = {
  access_token: 'header.payload.signature',
  token_type: 'bearer',
  expires_in: 3600,
  refresh_token: 'refresh',
  user: { id: 'user-1', email: 'tester@example.test', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' },
};

function rowsMatching(rows: readonly Record<string, unknown>[], params: URLSearchParams): Record<string, unknown>[] {
  const equal = [...params.entries()].filter(([, value]) => value.startsWith('eq.'));
  return rows.filter((row) => equal.every(([column, value]) => String(row[column]) === value.slice(3)));
}

function respond(answer: Answer, url: URL): Response {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (answer.total !== undefined) {
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const count = Array.isArray(answer.body) ? answer.body.length : 0;
    headers.set('Content-Range', count ? `${offset}-${offset + count - 1}/${answer.total}` : `*/${answer.total}`);
  }
  return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status ?? 200, headers });
}

function apiCall(url: URL, init: RequestInit | undefined): ApiCall {
  const isRpc = url.pathname.startsWith(RPC);
  const isView = !isRpc && url.pathname.startsWith(REST);
  const name = isRpc ? url.pathname.slice(RPC.length) : isView ? url.pathname.slice(REST.length) : url.pathname;
  const body = isRpc ? (JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>) : {};
  return { kind: isRpc ? 'rpc' : isView ? 'view' : 'other', name, url, body, ...(init ? { init } : {}) };
}

let instances = 0;

export async function mockCrm(role: Role, rpc: RpcHandler = () => undefined, rest: RestHandler = {}) {
  const rows: ViewRows = { workspaces: [{ id: 'ws-1', name: 'Test', role }], ...(typeof rest === 'function' ? {} : rest) };
  const calls: RpcCall[] = [];
  const log: ApiCall[] = [];
  const answerRest = async (call: ApiCall): Promise<Answer> => {
    const answer = typeof rest === 'function' ? await rest(call) : undefined;
    return answer ?? { body: rowsMatching(rows[call.name] ?? [], call.url.searchParams) };
  };
  const fetchMock: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.pathname === '/auth/v1/token') return respond({ body: { ...TOKEN, expires_at: Math.floor(Date.now() / 1000) + 3600 } }, url);
    const call = apiCall(url, init);
    log.push(call);
    if (call.kind !== 'rpc') return respond(await answerRest(call), url);
    calls.push({ name: call.name, body: call.body });
    return respond((await rpc(call)) ?? { status: 204 }, url);
  };
  const crm: Crm = createCrm({ url: 'http://api.test', anonKey: 'anon', fetch: fetchMock, realtime: false, storageKey: `test-${++instances}` });
  await crm.useSessionStore().signIn('tester@example.test', 'password-123');
  return { crm, calls, log };
}
