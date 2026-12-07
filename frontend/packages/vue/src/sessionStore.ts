import { defineStore } from 'pinia';
import { computed, shallowRef } from 'vue';
import type { CrmSession, SessionState } from '@crm/core';
import { cacheScope } from './keys';

export function defineSessionStore(session: CrmSession) {
  return defineStore('crm-session', () => {
    const state = shallowRef<SessionState>(session.state);
    session.subscribe((next) => {
      state.value = next;
    });

    const status = computed(() => state.value.status);
    const user = computed(() => state.value.user);
    const workspaces = computed(() => state.value.workspaces);
    const workspace = computed(() => state.value.workspace);
    const role = computed(() => state.value.workspace?.role ?? null);
    const isOwner = computed(() => role.value === 'owner');
    const ready = computed(() => state.value.status === 'ready');
    const scope = computed(() => cacheScope(state.value));

    return {
      status,
      user,
      workspaces,
      workspace,
      role,
      isOwner,
      ready,
      scope,
      start: () => session.start(),
      signIn: (email: string, password: string) => session.signIn(email, password),
      signOut: () => session.signOut(),
      selectWorkspace: (id: string) => session.selectWorkspace(id),
      refreshWorkspaces: () => session.refreshWorkspaces(),
    };
  });
}

export type SessionStore = ReturnType<ReturnType<typeof defineSessionStore>>;
