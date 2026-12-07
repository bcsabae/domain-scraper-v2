import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, effectScope } from 'vue';
import { callRpc, fetchView, type CrmClient, type Role } from '@crm/core';
import {
  createCrm,
  isInProgressStage,
  isTriageStage,
  useBulkAction,
  useCampaignBoard,
  useCampaignStages,
  useLeadPresets,
  useSession,
  type Crm,
} from '../../src';
import { Sandbox, stack, type Login } from '../../../core/test/integration/stack';

const sandbox = new Sandbox();
const apps: Crm[] = [];
let owner: Login;
let workspace: string;
let campaignId: string;
let enrollments: string[];

async function setUpCampaign(client: CrmClient, role: Role) {
  const call = <R extends Parameters<typeof callRpc>[1]>(name: R, args: Parameters<typeof callRpc<R>>[2]) => callRpc(client, name, args, role);
  const pipelines = await fetchView(client, { view: 'pipelines', columns: ['id'], filters: [{ column: 'kind', op: 'eq', value: 'outreach' }] });
  const pipelineId = pipelines.rows[0]?.id as string;
  const account = await call('save_mail_account', { p_provider: 'gmail', p_login_email: 'leads@example.test' });
  const sender = await call('save_sender_identity', { p_values: { mail_account_id: account, email: 'leads@example.test', display_name: 'Leads' } });
  const campaign = await call('create_campaign', { p_values: { name: 'Leads check', pipeline_id: pipelineId, sender_identity_id: sender, view: { theme: 'kept' } } });
  const companies = await Promise.all(
    ['Alpha', 'Beta', 'Gamma'].map((name) => call('upsert_company', { p_values: { name: `${name} Kft.` }, p_presences: [{ kind: 'domain', url: `${name.toLowerCase()}-leads.example` }] })),
  );
  const ids = await call('enroll', { p_campaign_id: campaign, p_company_ids: companies });
  return { campaign, enrollments: ids };
}

async function signedIn() {
  const { API_URL, ANON_KEY } = stack();
  const crm = createCrm({ url: API_URL, anonKey: ANON_KEY, realtime: false });
  const app = createApp({ render: () => null });
  app.use(crm);
  apps.push(crm);
  const run = <T>(composable: () => T): T => app.runWithContext(() => effectScope().run(composable) as T);
  const session = run(() => useSession());
  await session.signIn(owner.email, owner.password);
  session.selectWorkspace(workspace);
  return { crm, run };
}

beforeAll(async () => {
  owner = await sandbox.login();
  workspace = sandbox.workspace('Leads', owner);
  sandbox.installPack('hu-webshop', workspace, owner);
  const session = await sandbox.session(owner);
  session.selectWorkspace(workspace);
  const setup = await setUpCampaign(session.client, 'owner');
  campaignId = setup.campaign;
  enrollments = setup.enrollments;
  await callRpc(session.client, 'move_stage', { p_enrollment_id: enrollments[0] as string, p_stage_key: 'qualified' }, 'owner');
});

afterAll(async () => {
  for (const crm of apps) crm.stop();
  await sandbox.cleanup();
});

describe('campaign stages and board', () => {
  it('reads the pipeline stages with the start stage and the counts', async () => {
    const { run } = await signedIn();
    const stages = run(() => useCampaignStages(campaignId));
    await expect.poll(() => stages.loaded.value).toBe(true);
    expect(stages.stages.value.filter((s) => s.isStart).map((s) => s.key)).toEqual(['new']);
    expect(stages.stages.value.filter((s) => s.is_automatic).map((s) => s.key)).toEqual(['strong', 'needs_check', 'dead']);
    expect(stages.counts.value).toMatchObject({ new: 2, qualified: 1, strong: 0 });
  });

  it('filters the board to triage and to in-progress leads', async () => {
    const { run } = await signedIn();
    const triage = run(() => useCampaignBoard({ campaignId, stageFilter: () => isTriageStage, sort: 'company_name' }));
    const inProgress = run(() => useCampaignBoard({ campaignId, stageFilter: () => isInProgressStage }));
    await expect.poll(() => triage.rows.value.map((r) => r.company_name)).toEqual(['Beta Kft.', 'Gamma Kft.']);
    expect(triage.total.value).toBe(2);
    await expect.poll(() => inProgress.rows.value.map((r) => r.company_name)).toEqual(['Alpha Kft.']);
  });

  it('pages the board', async () => {
    const { run } = await signedIn();
    const board = run(() => useCampaignBoard({ campaignId, sort: 'company_name', pageSize: 2 }));
    await expect.poll(() => board.rows.value.map((r) => r.company_name)).toEqual(['Alpha Kft.', 'Beta Kft.']);
    expect(board.pageCount.value).toBe(2);
    board.next();
    await expect.poll(() => board.rows.value.map((r) => r.company_name)).toEqual(['Gamma Kft.']);
  });

  it('moves leads in bulk, reports the ones that fail, and refreshes the board and counts', async () => {
    const { run } = await signedIn();
    const stages = run(() => useCampaignStages(campaignId));
    const triage = run(() => useCampaignBoard({ campaignId, stageFilter: () => isTriageStage }));
    await expect.poll(() => triage.total.value).toBe(2);
    const move = run(() => useBulkAction('move_stage'));
    const result = await move.run([
      { p_enrollment_id: enrollments[1] as string, p_stage_key: 'dead' },
      { p_enrollment_id: enrollments[1] as string, p_stage_key: 'no_such_stage' },
    ]);
    expect(result.done).toBe(1);
    expect(result.failed.map((f) => f.error.reason)).toEqual(['stage_not_found']);
    await expect.poll(() => stages.counts.value.dead).toBe(1);
    await expect.poll(() => triage.rows.value.find((r) => r.id === enrollments[1])?.stage_key).toBe('dead');
  });

  it('goes back to the last page with rows when a move empties the current one', async () => {
    const { run } = await signedIn();
    const board = run(() => useCampaignBoard({ campaignId, stageFilter: () => ({ keys: ['qualified', 'new'] }), sort: 'company_name', pageSize: 1 }));
    await expect.poll(() => board.pageCount.value).toBe(2);
    board.next();
    await expect.poll(() => board.rows.value.map((r) => r.company_name)).toEqual(['Gamma Kft.']);
    await run(() => useBulkAction('move_stage')).run([{ p_enrollment_id: enrollments[2] as string, p_stage_key: 'strong' }]);
    await expect.poll(() => board.pageIndex.value).toBe(0);
    await expect.poll(() => board.rows.value.map((r) => r.company_name)).toEqual(['Alpha Kft.']);
    expect(board.error.value).toBeNull();
  });
});

describe('column presets', () => {
  it('round-trips through update_campaign and keeps the rest of the view', async () => {
    const { run } = await signedIn();
    const presets = run(() => useLeadPresets(campaignId));
    await expect.poll(() => presets.isLoading.value).toBe(false);
    expect(presets.presets.value).toEqual([]);

    await presets.save({ name: 'Short', columns: ['company_name', 'stage'], sort: 'updated_at.desc' });
    await presets.save({ name: 'Crawl', columns: ['company_name', 'crawl'] });
    await expect.poll(() => presets.presets.value.map((p) => p.name)).toEqual(['Short', 'Crawl']);

    await presets.remove({ name: 'Short' });
    await expect.poll(() => presets.presets.value).toEqual([{ name: 'Crawl', columns: ['company_name', 'crawl'] }]);

    const triage = run(() => useLeadPresets(campaignId, 'triage'));
    await triage.save({ name: 'Wide', columns: ['company_name', 'domain'] });
    await expect.poll(() => triage.presets.value.map((p) => p.name)).toEqual(['Crawl', 'Wide']);
    expect(presets.presets.value.map((p) => p.name)).toEqual(['Crawl']);

    const session = await sandbox.session(owner);
    session.selectWorkspace(workspace);
    const stored = await fetchView(session.client, { view: 'campaigns', columns: ['view'], filters: [{ column: 'id', op: 'eq', value: campaignId }] });
    expect(stored.rows[0]?.view).toEqual({
      theme: 'kept',
      presets: [
        { name: 'Crawl', columns: ['company_name', 'crawl'] },
        { name: 'Wide', columns: ['company_name', 'domain'], table: 'triage' },
      ],
    });
  });
});
