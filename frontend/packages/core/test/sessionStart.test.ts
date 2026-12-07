import { describe, expect, it, vi } from 'vitest';
import { CrmSession, type CrmClient } from '../src';

type AuthCallback = (event: string, session: { user: { id: string; email: string } } | null) => void;

function stubClient() {
  const user = { id: 'user-1', email: 'a@example.test' };
  const callbacks: AuthCallback[] = [];
  const workspacesRead = vi.fn(async () => ({ data: [{ id: 'ws-1', name: 'One', role: 'owner' }], error: null }));
  let workspaceId: string | null = null;
  const client = {
    supabase: {
      auth: {
        onAuthStateChange: (callback: AuthCallback) => {
          callbacks.push(callback);
          callback('INITIAL_SESSION', { user });
          return { data: { subscription: { unsubscribe: () => {} } } };
        },
        getSession: async () => ({ data: { session: { user } }, error: null }),
      },
      from: () => ({ select: () => ({ order: workspacesRead }) }),
    },
    workspaceId: () => workspaceId,
    setWorkspace: (id: string | null) => {
      workspaceId = id;
    },
  } as unknown as CrmClient;
  return { client, callbacks, workspacesRead, user };
}

describe('session start', () => {
  it('loads the workspaces once and ends ready despite the initial auth event', async () => {
    const { client, workspacesRead } = stubClient();
    const session = new CrmSession(client);
    const state = await session.start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(state.status).toBe('ready');
    expect(session.state.status).toBe('ready');
    expect(workspacesRead).toHaveBeenCalledOnce();
    expect(client.workspaceId()).toBe('ws-1');
  });

  it('drops the previous user at once when another user signs in elsewhere', async () => {
    const { client, callbacks } = stubClient();
    const session = new CrmSession(client);
    await session.start();
    callbacks[0]?.('SIGNED_IN', { user: { id: 'user-2', email: 'b@example.test' } });
    expect(session.state).toMatchObject({ status: 'loading', user: null, workspace: null });
    expect(client.workspaceId()).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(session.state.user?.id).toBe('user-2');
  });

  it('never falls back to the previous user when loading the new one fails', async () => {
    const { client, callbacks, workspacesRead } = stubClient();
    const session = new CrmSession(client);
    await session.start();
    workspacesRead.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    callbacks[0]?.('SIGNED_IN', { user: { id: 'user-2', email: 'b@example.test' } });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(session.state.user?.id).not.toBe('user-1');
    expect(session.state.status).toBe('signed_out');
    expect(client.workspaceId()).toBeNull();
  });
});
