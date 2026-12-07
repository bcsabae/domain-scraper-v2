import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, effectScope, nextTick } from 'vue';
import { callRpc, type WorkspaceMemory } from '@crm/core';
import { createCrm, useAction, useFieldDefinitions, useJob, usePagedView, useSession, useView, type Crm } from '../../src';
import { Sandbox, stack, type Login } from '../../../core/test/integration/stack';

const sandbox = new Sandbox();
const apps: Crm[] = [];
let owner: Login;
let workspaceA: string;
let workspaceB: string;

function mountCrm(options: { realtime?: boolean; workspaceMemory?: WorkspaceMemory } = {}) {
  const { API_URL, ANON_KEY } = stack();
  const statuses: string[] = [];
  const crm = createCrm({ url: API_URL, anonKey: ANON_KEY, ...options, onRealtimeStatus: (status) => statuses.push(status) });
  const app = createApp({ render: () => null });
  app.use(crm);
  apps.push(crm);
  const run = <T>(composable: () => T): T => {
    const scope = effectScope();
    return app.runWithContext(() => scope.run(composable) as T);
  };
  const subscribed = () => expect.poll(() => statuses.at(-1), { timeout: 10000 }).toBe('SUBSCRIBED');
  return { crm, run, subscribed };
}

async function signedIn(login: Login, workspaceId: string, options: { realtime?: boolean } = {}) {
  const mounted = mountCrm(options);
  const session = mounted.run(() => useSession());
  await session.signIn(login.email, login.password);
  session.selectWorkspace(workspaceId);
  return { ...mounted, session };
}

const names = (rows: readonly { name: string | null }[]) => rows.map((r) => r.name);

beforeAll(async () => {
  owner = await sandbox.login();
  workspaceA = sandbox.workspace('Vue A', owner);
  workspaceB = sandbox.workspace('Vue B', owner);
});

afterAll(async () => {
  for (const crm of apps) {
    await crm.client.supabase.removeAllChannels();
    crm.stop();
  }
  await sandbox.cleanup();
});

describe('session store', () => {
  it('follows sign-in and the workspace choice', async () => {
    const { run } = mountCrm();
    const session = run(() => useSession());
    expect(session.status).toBe('loading');
    await session.signIn(owner.email, owner.password);
    expect(session.status).toBe('choosing_workspace');
    session.selectWorkspace(workspaceA);
    expect(session.ready).toBe(true);
    expect(session.isOwner).toBe(true);
    await session.signOut();
    expect(session.status).toBe('signed_out');
  });
});

describe('reading and acting', () => {
  it('an action refreshes the views it changes, without realtime', async () => {
    const { run } = await signedIn(owner, workspaceA, { realtime: false });
    const companies = run(() => useView('companies', { columns: ['id', 'name'], order: [{ column: 'name' }] }));
    await expect.poll(() => companies.isLoading.value).toBe(false);
    expect(companies.rows.value).toEqual([]);

    const create = run(() => useAction('upsert_company'));
    expect(create.allowed.value).toBe(true);
    await create.run({ p_values: { name: 'Acted Kft.' } });
    await expect.poll(() => names(companies.rows.value)).toEqual(['Acted Kft.']);
  });

  it('a realtime event refetches without any action here', async () => {
    const watcher = await signedIn(owner, workspaceA);
    const companies = watcher.run(() => useView('companies', { columns: ['name'], filters: [{ column: 'name', op: 'eq', value: 'Remote Kft.' }] }));
    await expect.poll(() => companies.isLoading.value).toBe(false);
    expect(companies.rows.value).toEqual([]);
    await watcher.subscribed();

    const other = await sandbox.session(owner);
    other.selectWorkspace(workspaceA);
    await callRpc(other.client, 'upsert_company', { p_values: { name: 'Remote Kft.' } }, other.role);

    await expect.poll(() => names(companies.rows.value), { timeout: 10000 }).toEqual(['Remote Kft.']);
  });

  it('never shows the previous workspace or the previous user', async () => {
    const { run, session } = await signedIn(owner, workspaceB, { realtime: false });
    await run(() => useAction('upsert_company')).run({ p_values: { name: 'Leak check B Kft.' } });
    const companies = run(() => useView('companies', { columns: ['name'], order: [{ column: 'name' }] }));
    await expect.poll(() => names(companies.rows.value)).toContain('Leak check B Kft.');

    session.selectWorkspace(workspaceA);
    await nextTick();
    expect(names(companies.rows.value)).not.toContain('Leak check B Kft.');
    await expect.poll(() => companies.isLoading.value).toBe(false);
    expect(names(companies.rows.value)).not.toContain('Leak check B Kft.');

    await session.signOut();
    await nextTick();
    expect(companies.rows.value).toEqual([]);
    expect(companies.total.value).toBeNull();
  });

  it('never shows the previous user after a sign-in without sign-out', async () => {
    const secondLogin = await sandbox.login();
    sandbox.member(workspaceA, secondLogin, 'member');
    let remembered: string | null = null;
    const memory: WorkspaceMemory = { read: () => remembered, write: (_userId, workspaceId) => (remembered = workspaceId) };
    const { run } = mountCrm({ realtime: false, workspaceMemory: memory });
    const session = run(() => useSession());
    await session.signIn(owner.email, owner.password);
    session.selectWorkspace(workspaceA);
    await run(() => useAction('upsert_company')).run({ p_values: { name: 'First user Kft.' } });
    const companies = run(() => useView('companies', { columns: ['name'] }));
    await expect.poll(() => names(companies.rows.value)).toContain('First user Kft.');

    await session.signIn(secondLogin.email, secondLogin.password);
    expect(session.user?.id).toBe(secondLogin.id);
    expect(session.workspace?.id).toBe(workspaceA);
    await nextTick();
    expect(companies.rows.value).toEqual([]);
    await expect.poll(() => names(companies.rows.value)).toContain('First user Kft.');
  });

  it('realtime follows a workspace switch', async () => {
    const watcher = await signedIn(owner, workspaceA);
    watcher.session.selectWorkspace(workspaceB);
    const companies = watcher.run(() => useView('companies', { columns: ['name'], filters: [{ column: 'name', op: 'eq', value: 'Remote B Kft.' }] }));
    await expect.poll(() => companies.isLoading.value).toBe(false);
    await watcher.subscribed();

    const other = await sandbox.session(owner);
    other.selectWorkspace(workspaceB);
    await callRpc(other.client, 'upsert_company', { p_values: { name: 'Remote B Kft.' } }, other.role);
    await expect.poll(() => names(companies.rows.value), { timeout: 10000 }).toEqual(['Remote B Kft.']);
  });

  it('switching the workspace shows only that workspace', async () => {
    const { run, session } = await signedIn(owner, workspaceB);
    const create = run(() => useAction('upsert_company'));
    await create.run({ p_values: { name: 'Only in B Kft.' } });
    const companies = run(() =>
      useView('companies', { columns: ['name'], filters: [{ column: 'name', op: 'in', value: ['Only in B Kft.', 'Acted Kft.'] }], order: [{ column: 'name' }] }),
    );
    await expect.poll(() => names(companies.rows.value)).toEqual(['Only in B Kft.']);
    session.selectWorkspace(workspaceA);
    await nextTick();
    await expect.poll(() => names(companies.rows.value)).toEqual(['Acted Kft.']);
  });

  it('pages through a view', async () => {
    const { run } = await signedIn(owner, workspaceB);
    const create = run(() => useAction('upsert_company'));
    for (const n of [1, 2, 3, 4, 5]) await create.run({ p_values: { name: `Page ${n}` } });
    const paged = run(() =>
      usePagedView('companies', { columns: ['name'], filters: [{ column: 'name', op: 'ilike', value: 'Page *' }], order: [{ column: 'name' }] }, { pageSize: 2 }),
    );
    await expect.poll(() => paged.pageCount.value).toBe(3);
    expect(names(paged.rows.value)).toEqual(['Page 1', 'Page 2']);
    paged.next();
    await expect.poll(() => names(paged.rows.value)).toEqual(['Page 3', 'Page 4']);
    paged.goTo(9);
    await expect.poll(() => names(paged.rows.value)).toEqual(['Page 5']);
    expect(paged.hasNext.value).toBe(false);
  });
});

describe('roles', () => {
  it('hides owner-only actions from a member and reports a refused call', async () => {
    const memberLogin = await sandbox.login();
    sandbox.member(workspaceA, memberLogin, 'member');
    const { run } = await signedIn(memberLogin, workspaceA);
    const rotate = run(() => useAction('rotate_ingest_key'));
    expect(rotate.allowed.value).toBe(false);
    await expect(rotate.run({})).rejects.toMatchObject({ kind: 'forbidden' });
    expect(rotate.error.value?.kind).toBe('forbidden');
  });
});

describe('jobs and fields', () => {
  it('follows a queued job', async () => {
    const { run } = await signedIn(owner, workspaceA);
    const company = await run(() => useAction('upsert_company')).run({
      p_values: { name: 'Crawl Kft.' },
      p_presences: [{ kind: 'domain', url: 'crawl-kft.example' }],
    });
    const queued = await run(() => useAction('queue_crawl')).run({ p_company_ids: [company] });
    expect(queued).toBe(1);
    const jobs = run(() => useView('jobs', { columns: ['id', 'kind'], filters: [{ column: 'company_id', op: 'eq', value: company }] }));
    await expect.poll(() => jobs.rows.value.length).toBeGreaterThan(0);
    const job = run(() => useJob(() => jobs.rows.value[0]?.id));
    await expect.poll(() => job.status.value).toBe('queued');
    expect(job.finished.value).toBe(false);
  });

  it('lists field definitions of an entity, including the campaign-free ones', async () => {
    const { run } = await signedIn(owner, workspaceA);
    await run(() => useAction('define_field')).run({ p_entity: 'company', p_key: 'brand_name', p_label: 'Brand name', p_type: 'text' });
    const fields = run(() => useFieldDefinitions('company'));
    await expect.poll(() => fields.byKey.value.get('brand_name')?.label).toBe('Brand name');
  });
});
