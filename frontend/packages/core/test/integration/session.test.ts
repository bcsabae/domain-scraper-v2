import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CrmError, fetchView } from '../../src';
import { Sandbox, type Login } from './stack';

const sandbox = new Sandbox();
let owner: Login;
let workspaceA: string;
let workspaceB: string;

beforeAll(async () => {
  owner = await sandbox.login();
  workspaceA = sandbox.workspace('Session A', owner);
  workspaceB = sandbox.workspace('Session B', owner);
});

afterAll(() => sandbox.cleanup());

describe('session edge cases', () => {
  it('ignores a remembered workspace the login is no longer in', async () => {
    const session = await sandbox.session(owner, { read: () => '00000000-0000-4000-8000-000000000000', write: () => {} });
    expect(session.state.status).toBe('choosing_workspace');
  });

  it('uses a remembered workspace the login is in', async () => {
    const session = await sandbox.session(owner, { read: () => workspaceB, write: () => {} });
    expect(session.state.workspace?.id).toBe(workspaceB);
  });

  it('keeps the selected workspace and its header while refreshing the list', async () => {
    const session = await sandbox.session(owner);
    session.selectWorkspace(workspaceA);
    const refreshing = session.refreshWorkspaces();
    expect(session.client.workspaceId()).toBe(workspaceA);
    const read = fetchView(session.client, { view: 'companies', columns: ['id'] });
    await expect(read).resolves.toBeDefined();
    expect((await refreshing).workspace?.id).toBe(workspaceA);
  });

  it('a worker login gets no_access', async () => {
    const workerLogin = await sandbox.login();
    sandbox.member(workspaceA, workerLogin, 'worker');
    const session = await sandbox.session(workerLogin);
    expect(session.state.status).toBe('no_access');
    expect(session.client.workspaceId()).toBeNull();
  });

  it('follows a role change after the server refuses a call', async () => {
    const login = await sandbox.login();
    sandbox.member(workspaceA, login, 'owner');
    const session = await sandbox.session(login);
    expect(session.role).toBe('owner');
    sandbox.setMembership(workspaceA, login, { role: 'member' });
    await session.handleError(new CrmError('forbidden', '42501', 'forbidden'));
    expect(session.role).toBe('member');
  });

  it('drops a workspace whose membership was deactivated', async () => {
    const login = await sandbox.login();
    sandbox.member(workspaceA, login, 'member');
    sandbox.member(workspaceB, login, 'member');
    const session = await sandbox.session(login);
    session.selectWorkspace(workspaceA);
    sandbox.setMembership(workspaceA, login, { deactivated: true });
    const read = fetchView(session.client, { view: 'companies', columns: ['id'] });
    await expect(read).rejects.toMatchObject({ reason: 'not_a_member' });
    await session.handleError(await read.catch((e: unknown) => e));
    expect(session.state.workspaces.map((w) => w.id)).toEqual([workspaceB]);
    expect(session.state.status).toBe('ready');
    expect(session.state.workspace?.id).toBe(workspaceB);
  });

  it('signs out when the server rejects the session', async () => {
    const session = await sandbox.session(owner);
    await session.handleError(new CrmError('auth', 'PGRST301', 'session_expired'));
    expect(session.state.status).toBe('signed_out');
    expect(session.client.workspaceId()).toBeNull();
  });

  it('follows a sign-out that did not come from the session', async () => {
    const session = await sandbox.session(owner);
    session.selectWorkspace(workspaceA);
    await session.client.supabase.auth.signOut({ scope: 'local' });
    await expect.poll(() => session.state.status).toBe('signed_out');
    expect(session.client.workspaceId()).toBeNull();
  });
});
