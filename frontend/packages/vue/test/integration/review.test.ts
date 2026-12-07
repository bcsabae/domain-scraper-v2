import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, effectScope } from 'vue';
import { callRpc, fetchView, type CrmClient, type CrmError } from '@crm/core';
import {
  contactCandidates,
  createCrm,
  useAction,
  useMessageCounts,
  useMessageQueue,
  useRow,
  useSendJob,
  useSession,
  useTimeline,
  type Crm,
} from '../../src';
import { Sandbox, stack, type Login } from '../../../core/test/integration/stack';

const sandbox = new Sandbox();
const apps: Crm[] = [];
let owner: Login;
let workspace: string;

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

const rpc = <R extends Parameters<typeof callRpc>[1]>(client: CrmClient, name: R, args: Parameters<typeof callRpc<R>>[2]) => callRpc(client, name, args, 'owner');

async function outreachCampaign(client: CrmClient) {
  const pipelines = await fetchView(client, { view: 'pipelines', columns: ['id', 'kind'] });
  const pipeline = pipelines.rows.find((p) => p.kind === 'outreach');
  if (!pipeline) throw new Error('pack pipeline missing');
  const account = await rpc(client, 'save_mail_account', { p_provider: 'gmail', p_login_email: 'sender@agency.example' });
  const sender = await rpc(client, 'save_sender_identity', { p_values: { mail_account_id: account, email: 'sender@agency.example', display_name: 'Sam Sender' } });
  const template = await rpc(client, 'save_template', {
    p_values: { key: 'first_touch', subject: 'Hello {{brand_name}}', body: 'Dear {{greeting_name}},\n\nA short note.\n\n{{sender_name}}' },
  });
  const campaign = await rpc(client, 'create_campaign', { p_values: { name: 'Review flow', pipeline_id: pipeline.id, sender_identity_id: sender, default_send_mode: 'draft_only' } });
  await rpc(client, 'save_sequence_steps', { p_campaign_id: campaign, p_steps: [{ channel: 'email', template_id: template }] });
  return campaign;
}

beforeAll(async () => {
  owner = await sandbox.login();
  workspace = sandbox.workspace('Review pieces', owner);
  sandbox.installPack('hu-webshop', workspace, owner);
});

afterAll(async () => {
  for (const crm of apps) crm.stop();
  await sandbox.cleanup();
});

describe('lead review against the stack', () => {
  it('picking a crawl contact makes it the primary contact', async () => {
    const { crm, run } = await signedIn();
    const companyId = await rpc(crm.client, 'upsert_company', { p_values: { name: 'Pick Ltd' } });
    const company = run(() => useRow('company_detail', companyId));
    await expect.poll(() => company.row.value?.id).toBe(companyId);
    expect(company.row.value?.primary_contact_id).toBeNull();

    const pick = run(() => useAction('pick_contact'));
    const contactId = await pick.run({ p_company_id: companyId, p_email: 'anna@pick.example', p_source_url: 'https://pick.example/contact' });
    await expect.poll(() => company.row.value?.primary_contact_id).toBe(contactId);

    const candidates = contactCandidates({
      contacts: company.row.value?.contacts,
      primaryContactId: company.row.value?.primary_contact_id,
      extracts: { contacts: [{ email: 'ANNA@pick.example', page_url: 'https://pick.example/contact' }] },
      ownDomains: ['pick.example'],
    });
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({ contactId, isPrimary: true, email: 'anna@pick.example' });
  });

  it('a note shows on the company timeline', async () => {
    const { crm, run } = await signedIn();
    const companyId = await rpc(crm.client, 'upsert_company', { p_values: { name: 'Timeline Ltd' } });
    const timeline = run(() => useTimeline('company_id', companyId));
    await expect.poll(() => timeline.isLoading.value).toBe(false);
    const note = run(() => useAction('add_note'));
    await note.run({ p_subject: { company_id: companyId }, p_text: 'Called, call back after the holidays' });
    await expect.poll(() => timeline.rows.value.map((row) => (row.payload as { text?: string }).text)).toContain('Called, call back after the holidays');
  });

  it('drafts, names missing placeholders, approves, schedules and marks a message sent', async () => {
    const { crm, run } = await signedIn();
    const campaignId = await outreachCampaign(crm.client);
    const companyId = await rpc(crm.client, 'upsert_company', { p_values: { name: 'Draft Ltd', brand_name: 'Drafty' } });
    await rpc(crm.client, 'pick_contact', { p_company_id: companyId, p_email: 'buyer@drafty.example', p_name: 'Bea Buyer' });
    const [enrollmentId] = await rpc(crm.client, 'enroll', { p_campaign_id: campaignId, p_company_ids: [companyId] });
    if (!enrollmentId) throw new Error('enroll returned nothing');

    const draft = run(() => useAction('draft_message'));
    const refused = await draft.run({ p_enrollment_id: enrollmentId }).catch((error: CrmError) => error);
    expect(refused).toMatchObject({ reason: 'empty_placeholder', details: 'greeting_name' });

    await rpc(crm.client, 'set_fields', { p_entity: 'company', p_id: companyId, p_values: { greeting_name: 'Bea' } });
    const drafts = run(() => useMessageQueue('drafts', campaignId));
    const queued = run(() => useMessageQueue('queued', campaignId));
    const counts = run(() => useMessageCounts(campaignId));
    const messageId = await draft.run({ p_enrollment_id: enrollmentId });
    await expect.poll(() => drafts.rows.value.map((m) => m.id)).toEqual([messageId]);
    await expect.poll(() => counts.counts.value).toEqual({ drafts: 1, follow_ups: 0, queued: 0, sent: 0, replies: 0, failed: 0 });
    expect(drafts.rows.value[0]).toMatchObject({ subject: 'Hello Drafty', to_email: 'buyer@drafty.example', status: 'draft' });

    await run(() => useAction('approve_message')).run({ p_message_id: messageId });
    await expect.poll(() => queued.rows.value.map((m) => [m.id, m.status, m.delivery])).toEqual([[messageId, 'approved', 'gmail_draft']]);
    await expect.poll(() => drafts.rows.value).toEqual([]);
    await expect.poll(() => counts.counts.value).toMatchObject({ drafts: 0, queued: 1 });
    const sendJob = run(() => useSendJob(messageId));
    await expect.poll(() => sendJob.latest.value?.status).toBe('queued');

    const sendAt = new Date(Date.now() + 86400000).toISOString();
    await run(() => useAction('schedule_message')).run({ p_message_id: messageId, p_send_at: sendAt });
    await expect.poll(() => queued.rows.value[0]?.status).toBe('scheduled');
    await run(() => useAction('unschedule_message')).run({ p_message_id: messageId });
    await expect.poll(() => queued.rows.value[0]?.status).toBe('approved');

    const sent = run(() => useMessageQueue('sent', campaignId));
    await run(() => useAction('mark_sent')).run({ p_message_id: messageId });
    await expect.poll(() => sent.rows.value.map((m) => m.id)).toEqual([messageId]);
    await expect.poll(() => queued.rows.value).toEqual([]);

    const sendJobs = await fetchView(crm.client, { view: 'jobs', columns: ['status', 'kind'], filters: [{ column: 'kind', op: 'eq', value: 'send' }] });
    expect(sendJobs.rows.every((j) => j.status === 'cancelled')).toBe(true);
  });
});
