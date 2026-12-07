import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { createPinia, type Pinia } from 'pinia';
import { inject, type App, type InjectionKey } from 'vue';
import {
  createCrmClient,
  CrmSession,
  noWorkspaceMemory,
  refreshesForEvent,
  subscribeToWorkspace,
  type CrmClient,
  type CrmConfig,
  type SessionState,
  type WorkspaceEvent,
  type WorkspaceMemory,
} from '@crm/core';
import { cacheScope, scopeKey } from './keys';
import { refreshViews } from './refresh';
import { defineSessionStore, type SessionStore } from './sessionStore';

export interface CrmOptions extends CrmConfig {
  readonly workspaceMemory?: WorkspaceMemory;
  readonly queryClient?: QueryClient;
  readonly pinia?: Pinia;
  readonly onEvent?: (event: WorkspaceEvent) => void;
  readonly onRealtimeStatus?: (status: string) => void;
  readonly realtime?: boolean;
}

export interface Crm {
  readonly client: CrmClient;
  readonly session: CrmSession;
  readonly queryClient: QueryClient;
  readonly pinia: Pinia;
  readonly useSessionStore: () => SessionStore;
  readonly install: (app: App) => void;
  readonly start: () => Promise<SessionState>;
  readonly stop: () => void;
}

export const CRM_KEY: InjectionKey<Crm> = Symbol('crm');

export function browserWorkspaceMemory(prefix = 'crm.workspace'): WorkspaceMemory {
  const storage = globalThis.localStorage;
  storage?.removeItem(prefix);
  const key = (userId: string) => `${prefix}:${userId}`;
  return {
    read: (userId) => storage?.getItem(key(userId)) ?? null,
    write: (userId, workspaceId) => (workspaceId ? storage?.setItem(key(userId), workspaceId) : storage?.removeItem(key(userId))),
  };
}

type RealtimeOptions = Pick<CrmOptions, 'onEvent' | 'onRealtimeStatus'> & { readonly realtime: boolean };

function followWorkspace(crm: Omit<Crm, 'install' | 'start' | 'stop'>, options: RealtimeOptions): () => void {
  let followed: string | null = null;
  let unsubscribe: (() => void) | null = null;

  const follow = (state: SessionState) => {
    const next = cacheScope(state);
    if (next === followed) return;
    unsubscribe?.();
    unsubscribe = null;
    if (followed) crm.queryClient.removeQueries({ queryKey: scopeKey(followed) });
    followed = next;
    const workspaceId = state.workspace?.id;
    if (!next || !workspaceId || !options.realtime) return;
    unsubscribe = subscribeToWorkspace(crm.client, workspaceId, {
      onEvent: (event) => {
        void refreshViews(crm.queryClient, next, refreshesForEvent(event.type));
        options.onEvent?.(event);
      },
      onResync: () => void refreshViews(crm.queryClient, next, 'all'),
      ...(options.onRealtimeStatus ? { onStatus: options.onRealtimeStatus } : {}),
    });
  };

  const stopListening = crm.session.subscribe(follow);
  follow(crm.session.state);
  return () => {
    stopListening();
    unsubscribe?.();
  };
}

function reportErrorsToSession(queryClient: QueryClient, session: CrmSession): () => void {
  const report = (error: unknown) => void session.handleError(error);
  const stopQueries = queryClient.getQueryCache().subscribe((event) => {
    if (event.type === 'updated' && event.action.type === 'error') report(event.action.error);
  });
  const stopMutations = queryClient.getMutationCache().subscribe((event) => {
    if (event.type === 'updated' && event.action.type === 'error') report(event.action.error);
  });
  return () => {
    stopQueries();
    stopMutations();
  };
}

export function createCrm(options: CrmOptions): Crm {
  const client = createCrmClient(options);
  const session = new CrmSession(client, options.workspaceMemory ?? noWorkspaceMemory);
  const queryClient =
    options.queryClient ??
    new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30000, refetchOnWindowFocus: false } } });
  const pinia = options.pinia ?? createPinia();
  const useSessionStore = defineSessionStore(session);
  const base = { client, session, queryClient, pinia, useSessionStore: () => useSessionStore(pinia) };
  const stopFollowing = followWorkspace(base, {
    realtime: options.realtime ?? true,
    ...(options.onEvent ? { onEvent: options.onEvent } : {}),
    ...(options.onRealtimeStatus ? { onRealtimeStatus: options.onRealtimeStatus } : {}),
  });
  const stopErrors = reportErrorsToSession(queryClient, session);

  return {
    ...base,
    install(app) {
      if (!app.config.globalProperties.$pinia) app.use(pinia);
      app.use(VueQueryPlugin, { queryClient });
      app.provide(CRM_KEY, this);
    },
    start: () => session.start(),
    stop: () => {
      stopFollowing();
      stopErrors();
      session.stop();
      queryClient.clear();
    },
  };
}

export function useCrm(): Crm {
  const crm = inject(CRM_KEY, null);
  if (!crm) throw new Error('useCrm: install the CRM plugin with app.use(createCrm(...))');
  return crm;
}

export function useSession(): SessionStore {
  return useCrm().useSessionStore();
}
