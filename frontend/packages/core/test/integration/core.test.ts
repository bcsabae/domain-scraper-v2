import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { callRpc, CrmError, fetchRow, fetchView, subscribeToWorkspace, type CrmSession, type WorkspaceEvent } from '../../src';
import { Sandbox, type Login } from './stack';

const sandbox = new Sandbox();
let owner: Login;
let workspaceA: string;
let workspaceB: string;
let session: CrmSession;

const companyNames = async (s: CrmSession) =>
  (await fetchView(s.client, { view: 'companies', columns: ['name'], order: [{ column: 'name' }] })).rows.map((r) => r.name);

const createCompany = (s: CrmSession, name: string) =>
  callRpc(s.client, 'upsert_company', { p_values: { name } }, s.role);

beforeAll(async () => {
  owner = await sandbox.login();
  workspaceA = sandbox.workspace('Pavement A', owner);
  workspaceB = sandbox.workspace('Pavement B', owner);
  session = await sandbox.session(owner);
});

afterAll(() => sandbox.cleanup());

describe('sign-in and workspace choice', () => {
  it('asks for a workspace when the login has two', () => {
    expect(session.state.status).toBe('choosing_workspace');
    expect(session.state.workspaces.map((w) => w.id).sort()).toEqual([workspaceA, workspaceB].sort());
    expect(session.state.workspaces.every((w) => w.role === 'owner')).toBe(true);
  });

  it('picks the only workspace by itself', async () => {
    const solo = await sandbox.login();
    const soloWorkspace = sandbox.workspace('Pavement solo', solo);
    const soloSession = await sandbox.session(solo);
    expect(soloSession.state.status).toBe('ready');
    expect(soloSession.state.workspace?.id).toBe(soloWorkspace);
  });

  it('refuses a wrong password with a readable error', async () => {
    const other = new Sandbox().client();
    const { CrmSession } = await import('../../src');
    const attempt = new CrmSession(other).signIn(owner.email, 'wrong-password-123');
    await expect(attempt).rejects.toMatchObject({ kind: 'auth', reason: 'invalid_credentials' });
  });

  it('refuses selecting a workspace the login is not in', () => {
    expect(() => session.selectWorkspace('00000000-0000-4000-8000-000000000000')).toThrow(CrmError);
  });
});

describe('workspace scoping with a login in two workspaces', () => {
  it('refuses an RPC before a workspace is chosen', async () => {
    const call = createCompany(session, 'No workspace Kft.');
    await expect(call).rejects.toMatchObject({ kind: 'invalid', reason: 'workspace_ambiguous' });
  });

  it('maps the server answer for a missing header to workspace_ambiguous', async () => {
    const call = callRpc(session.client, 'upsert_company', { p_values: { name: 'No header Kft.' } }, 'owner');
    await expect(call).rejects.toMatchObject({ kind: 'invalid', code: '22023', reason: 'workspace_ambiguous' });
  });

  it('writes and reads follow the selected workspace', async () => {
    session.selectWorkspace(workspaceA);
    const idA = await createCompany(session, 'Alpha Kft.');
    session.selectWorkspace(workspaceB);
    const idB = await createCompany(session, 'Beta Kft.');

    expect(await companyNames(session)).toEqual(['Beta Kft.']);
    expect(await fetchRow(session.client, 'company_detail', idA)).toBeNull();

    session.selectWorkspace(workspaceA);
    expect(await companyNames(session)).toEqual(['Alpha Kft.']);
    expect((await fetchRow(session.client, 'company_detail', idA))?.name).toBe('Alpha Kft.');
    expect(await fetchRow(session.client, 'company_detail', idB)).toBeNull();
  });
});

describe('reads', () => {
  it('pages with a total count', async () => {
    session.selectWorkspace(workspaceA);
    for (const name of ['Paging 1', 'Paging 2', 'Paging 3']) await createCompany(session, name);
    const page = await fetchView(session.client, {
      view: 'companies',
      columns: ['id', 'name'],
      filters: [{ column: 'name', op: 'ilike', value: 'Paging*' }],
      order: [{ column: 'name', ascending: false }],
      page: { index: 1, size: 2 },
    });
    expect(page.total).toBe(3);
    expect(page.rows.map((r) => r.name)).toEqual(['Paging 1']);
  });
});

describe('errors', () => {
  it('maps a product error code to a user message', async () => {
    session.selectWorkspace(workspaceA);
    const call = callRpc(session.client, 'add_note', { p_subject: {}, p_text: 'x' }, session.role);
    await expect(call).rejects.toSatisfy((error: unknown) => {
      const e = error as CrmError;
      return e instanceof CrmError && e.kind === 'invalid' && e.code === '22023' && e.userMessage.length > 0;
    });
  });

  it('maps a not-found error', async () => {
    session.selectWorkspace(workspaceA);
    const call = callRpc(session.client, 'complete_task', { p_id: '00000000-0000-4000-8000-000000000000' }, session.role);
    await expect(call).rejects.toMatchObject({ kind: 'not_found', code: 'P0002' });
  });

  it('refuses worker RPCs without calling the server', async () => {
    const call = callRpc(session.client, 'claim_jobs', { p_kinds: ['crawl'], p_n: 1, p_worker: 'x' }, 'owner');
    await expect(call).rejects.toMatchObject({ kind: 'forbidden', reason: 'call_not_allowed' });
  });

  it('a member is refused an owner-only RPC', async () => {
    const memberLogin = await sandbox.login();
    sandbox.member(workspaceA, memberLogin, 'member');
    const member = await sandbox.session(memberLogin);
    const call = callRpc(member.client, 'rotate_ingest_key', {}, member.role);
    await expect(call).rejects.toMatchObject({ kind: 'forbidden' });
  });
});

describe('realtime', () => {
  it('delivers workspace events and only those of the subscribed workspace', async () => {
    session.selectWorkspace(workspaceA);
    const events: WorkspaceEvent[] = [];
    const joined = new Promise<void>((resolve) => {
      const stop = subscribeToWorkspace(session.client, workspaceA, {
        onEvent: (event) => events.push(event),
        onResync: () => {},
        onStatus: (status) => status === 'SUBSCRIBED' && resolve(),
      });
      afterAll(stop);
    });
    await joined;

    session.selectWorkspace(workspaceB);
    await createCompany(session, 'Silent Kft.');
    session.selectWorkspace(workspaceA);
    const id = await createCompany(session, 'Live Kft.');

    await expect.poll(() => events.find((e) => e.type === 'company.created' && e.row.company_id === id), { timeout: 10000 }).toBeTruthy();
    expect(events.filter((e) => e.type === 'company.created').map((e) => e.row.company_id)).toEqual([id]);
  });
});
