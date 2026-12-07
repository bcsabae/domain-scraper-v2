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

interface HeaderTarget<T> {
  setHeader(name: string, value: string): T;
}

export function forWorkspace<T extends HeaderTarget<T>>(builder: T, workspaceId: string | null): T {
  return workspaceId ? builder.setHeader(WORKSPACE_HEADER, workspaceId) : builder;
}

export interface CrmClient {
  readonly supabase: SupabaseApi;
  readonly workspaceId: () => string | null;
  readonly setWorkspace: (id: string | null) => void;
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

function needsWorkspace(url: string, restPrefix: string): boolean {
  if (!url.startsWith(restPrefix)) return false;
  const resource = url.slice(restPrefix.length).split(/[?/]/)[0];
  return resource !== 'workspaces';
}

function workspaceFetch(baseFetch: typeof fetch, restPrefix: string, workspaceId: () => string | null): typeof fetch {
  return (input, init) => {
    const id = workspaceId();
    if (!id || !needsWorkspace(requestUrl(input), restPrefix)) return baseFetch(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (headers.has(WORKSPACE_HEADER)) return baseFetch(input, init);
    headers.set(WORKSPACE_HEADER, id);
    return baseFetch(input, { ...init, headers });
  };
}

export function createCrmClient(config: CrmConfig): CrmClient {
  let workspaceId: string | null = null;
  const current = () => workspaceId;
  const baseFetch = config.fetch ?? globalThis.fetch.bind(globalThis);
  const restPrefix = `${config.url.replace(/\/$/, '')}/rest/v1/`;
  const supabase = createClient<Database, 'api_v1'>(config.url, config.anonKey, {
    db: { schema: 'api_v1' },
    auth: {
      persistSession: config.storage !== undefined,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      ...(config.storage ? { storage: config.storage } : {}),
      ...(config.storageKey ? { storageKey: config.storageKey } : {}),
    },
    global: { fetch: workspaceFetch(baseFetch, restPrefix, current) },
  });
  return {
    supabase,
    workspaceId: current,
    setWorkspace: (id) => {
      workspaceId = id;
    },
  };
}
