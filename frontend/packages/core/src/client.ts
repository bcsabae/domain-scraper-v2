import { createClient, type SupabaseClient, type SupportedStorage } from '@supabase/supabase-js';
import type { Database } from './api';

export type SupabaseApi = SupabaseClient<Database, 'api_v1'>;

export interface CrmConfig {
  readonly url: string;
  readonly anonKey: string;
  readonly storage?: SupportedStorage;
  readonly storageKey?: string;
  readonly fetch?: typeof fetch;
}

export const WORKSPACE_HEADER = 'x-workspace-id';

const UNSCOPED_RESOURCE = 'workspaces';

interface HeaderTarget<T> {
  setHeader(name: string, value: string): T;
}

export function forWorkspace<T extends HeaderTarget<T>>(builder: T, workspaceId: string | null): T {
  return workspaceId ? builder.setHeader(WORKSPACE_HEADER, workspaceId) : builder;
}

export interface CrmClient {
  readonly supabase: SupabaseApi;
  readonly workspaceId: () => string | null;
}

export interface WorkspaceScope {
  readonly workspaceId: string | null;
  readonly ready: boolean;
}

const scopeSetters = new WeakMap<CrmClient, (scope: WorkspaceScope) => void>();

export function bindClientScope(client: CrmClient, setter: (scope: WorkspaceScope) => void): void {
  scopeSetters.set(client, setter);
}

export function setClientScope(client: CrmClient, scope: WorkspaceScope): void {
  scopeSetters.get(client)?.(scope);
}

function requestUrl(input: RequestInfo | URL): URL | null {
  const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  try {
    return new URL(href);
  } catch {
    return null;
  }
}

export function restResource(input: RequestInfo | URL, rest: URL): string | null {
  const url = requestUrl(input);
  if (!url || url.origin !== rest.origin || !url.pathname.startsWith(rest.pathname)) return null;
  return url.pathname.slice(rest.pathname.length).split('/')[0] ?? '';
}

function refusedWithoutWorkspace(): Response {
  const body = { code: '22023', message: 'workspace_ambiguous', details: '', hint: 'refused by the client: no workspace header' };
  return new Response(JSON.stringify(body), { status: 400, headers: { 'Content-Type': 'application/json' } });
}

function workspaceFetch(baseFetch: typeof fetch, rest: URL, scope: () => WorkspaceScope): typeof fetch {
  return (input, init) => {
    const resource = restResource(input, rest);
    if (resource === null || resource === UNSCOPED_RESOURCE) return baseFetch(input, init);
    const { workspaceId, ready } = scope();
    if (!workspaceId) return ready ? Promise.resolve(refusedWithoutWorkspace()) : baseFetch(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (headers.has(WORKSPACE_HEADER)) return baseFetch(input, init);
    headers.set(WORKSPACE_HEADER, workspaceId);
    return baseFetch(input, { ...init, headers });
  };
}

export function createCrmClient(config: CrmConfig): CrmClient {
  let scope: WorkspaceScope = { workspaceId: null, ready: false };
  const baseFetch = config.fetch ?? globalThis.fetch.bind(globalThis);
  const rest = new URL('rest/v1/', `${config.url.replace(/\/$/, '')}/`);
  const supabase = createClient<Database, 'api_v1'>(config.url, config.anonKey, {
    db: { schema: 'api_v1' },
    auth: {
      persistSession: config.storage !== undefined,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      ...(config.storage ? { storage: config.storage } : {}),
      ...(config.storageKey ? { storageKey: config.storageKey } : {}),
    },
    global: { fetch: workspaceFetch(baseFetch, rest, () => scope) },
  });
  const client: CrmClient = { supabase, workspaceId: () => scope.workspaceId };
  bindClientScope(client, (next) => {
    scope = next;
  });
  return client;
}
