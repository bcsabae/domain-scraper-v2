import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  conditionSchema,
  enricherConfigSchema,
  scrapeProfileConfigSchema,
  SIGNAL_KINDS,
  signalValueSchema,
  toCrmError,
  WEBHOOK_EVENTS,
  workspaceSettingsSchema,
  type CrmError,
  type Json,
  type JsonSchema,
} from '@crm/core';
import { checkJson } from '../../../ui/src/settings/json/jsonCheck';
import { campaignToDraft, fieldOfServerError, pipelineToDraft, rulesToDraft, stepsToDraft, fillTemplate, useAction, useCampaign, useCampaignView, useEnrichers, useScrapeProfiles, useWebhooks, useCurrentWorkspace, useLeadPreview, usePipelines, useQualificationRules, useSequenceSteps, usePipelineStages, useSuppressions, useTemplates, type Crm } from '../../src';
import { campaignValues } from '../../src/settings/campaignDraft';
import { enricherToDraft, enricherValues } from '../../src/settings/enricherDraft';
import { outcomeReasonsValue } from '../../src/settings/outcomeReasons';
import { rulesPayload } from '../../src/settings/rulesDraft';
import { scrapeProfileToDraft, scrapeProfileValues } from '../../src/settings/scrapeProfileDraft';
import { stepsPayload } from '../../src/settings/sequenceDraft';
import { pipelineValues } from '../../src/settings/stagesDraft';
import { webhookToDraft, webhookValues } from '../../src/settings/webhookDraft';
import { workspaceSettingsChange } from '../../src/settings/workspaceSettingsDraft';
import { Sandbox, type Login } from '../../../core/test/integration/stack';
import { signedInCrm, type Mounted } from '../settings/harness';

const sandbox = new Sandbox();
const apps: Crm[] = [];
let owner: Login;
let member: Login;
let workspace: string;
let ownerCrm: Mounted;
let memberCrm: Mounted;
let senderId: string;
let pipelineId: string;

async function refusal(promise: Promise<unknown>): Promise<CrmError> {
  try {
    await promise;
  } catch (error) {
    return toCrmError(error);
  }
  throw new Error('expected the call to be refused');
}

async function newCampaign(name: string): Promise<string> {
  const draft = { ...campaignToDraft(null), name, pipeline_id: pipelineId, sender_identity_id: senderId };
  return ownerCrm.call('create_campaign', { p_values: campaignValues(draft, null) });
}

beforeAll(async () => {
  owner = await sandbox.login();
  member = await sandbox.login();
  workspace = sandbox.workspace('Settings', owner);
  sandbox.installPack('hu-webshop', workspace, owner);
  sandbox.member(workspace, member, 'member');
  ownerCrm = await signedInCrm(owner, workspace, apps);
  memberCrm = await signedInCrm(member, workspace, apps);
  const account = await ownerCrm.call('save_mail_account', { p_login_email: 'anna@agency.example', p_provider: 'gmail' });
  senderId = await ownerCrm.call('save_sender_identity', { p_values: { mail_account_id: account, email: 'anna@agency.example', display_name: 'Anna' } });
  const { data } = await ownerCrm.crm.client.supabase.from('pipelines').select('id').eq('kind', 'outreach').single();
  pipelineId = (data as { id: string }).id;
});

afterAll(async () => {
  for (const crm of apps) crm.stop();
  await sandbox.cleanup();
});

describe('campaign form values', () => {
  it('create and update round-trip on a pack workspace', async () => {
    const id = await newCampaign('Round trip');
    const campaign = memberCrm.run(() => useCampaign(id));
    await expect.poll(() => campaign.row.value?.name).toBe('Round trip');
    const draft = { ...campaignToDraft(campaign.row.value), stage_on_reply: 'replied', default_send_mode: 'scheduled' as const, send_delay_minutes: '15' };
    const update = memberCrm.run(() => useAction('update_campaign'));
    await update.run({ p_id: id, p_values: campaignValues(draft, campaign.row.value) });
    await expect.poll(() => campaign.row.value?.settings).toEqual({ stage_on_reply: 'replied', send_delay_minutes: 15 });
    expect(campaign.row.value?.default_send_mode).toBe('scheduled');
    expect(campaignToDraft(campaign.row.value)).toEqual(draft);
  });

  it('a stage the pipeline lacks is refused and points at its field', async () => {
    const id = await newCampaign('Bad stage');
    const draft = { ...campaignToDraft(null), name: 'Bad stage', pipeline_id: pipelineId, sender_identity_id: senderId, stage_on_deal: 'nowhere' };
    const error = await refusal(ownerCrm.call('update_campaign', { p_id: id, p_values: campaignValues(draft, null) }));
    expect(error.reason).toBe('unknown_campaign_stage');
    expect(fieldOfServerError(error, draft)).toBe('stage_on_deal');
  });
});

describe('stages and rules', () => {
  it('save_pipeline round-trips, and removing a stage that rules use is refused', async () => {
    const stages = memberCrm.run(() => usePipelineStages(pipelineId));
    await expect.poll(() => stages.rows.value.length).toBe(11);
    const pipelines = memberCrm.run(() => usePipelines('outreach'));
    await expect.poll(() => pipelines.rows.value.length).toBe(1);
    const draft = pipelineToDraft(pipelines.rows.value[0] ?? null, stages.rows.value);
    draft.stages.splice(7, 0, { key: 'proposal_sent', label: 'Proposal sent', kind: 'open', is_automatic: false, saved: false });
    const save = memberCrm.run(() => useAction('save_pipeline'));
    await save.run({ p_values: pipelineValues(draft, pipelineId) });
    await expect.poll(() => stages.rows.value.map((s) => s.key)).toContain('proposal_sent');
    expect(pipelineToDraft(pipelines.rows.value[0] ?? null, stages.rows.value)).toEqual({ ...draft, stages: draft.stages.map((s) => ({ ...s, saved: true })) });

    const campaignId = await newCampaign('Rules hold a stage');
    await memberCrm.call('save_qualification_rules', {
      p_campaign_id: campaignId,
      p_rules: [{ condition: { field: 'crawl_status', op: 'eq', value: 'failed' }, stage_key: 'proposal_sent' }],
    });
    const without = { ...draft, stages: draft.stages.filter((s) => s.key !== 'proposal_sent') };
    const error = await refusal(save.run({ p_values: pipelineValues(without, pipelineId) }));
    expect(error.reason).toBe('stage_in_use');
    expect(error.userMessage).toBe('This stage still has leads or deals. Move them first.');
  });

  it('qualification rules round-trip through the editor model', async () => {
    const campaignId = await newCampaign('Rules');
    const rules = [
      { condition: { field: 'crawl_status', op: 'in', value: ['failed', 'empty'] }, stage_key: 'dead', outcome_reason: 'no pages', asJson: false },
      {
        condition: { all: [{ field: 'crawl_status', op: 'eq', value: 'done' }, { any: [{ field: 'webshop_engine', op: 'exists' }] }] },
        stage_key: 'strong',
        outcome_reason: '',
        asJson: true,
      },
    ];
    for (const rule of rules) expect(checkJson(JSON.stringify(rule.condition), conditionSchema).problems).toEqual([]);
    await memberCrm.call('save_qualification_rules', { p_campaign_id: campaignId, p_rules: rulesPayload(rules) });
    const saved = memberCrm.run(() => useQualificationRules(campaignId));
    const stages = memberCrm.run(() => usePipelineStages(pipelineId));
    await expect.poll(() => saved.rows.value.length).toBe(2);
    await expect.poll(() => stages.rows.value.length).toBeGreaterThan(0);
    expect(rulesToDraft(saved.rows.value, stages.rows.value)).toEqual(rules);
  });

  it('a condition the schema refuses is also refused by the server', async () => {
    const campaignId = await newCampaign('Bad rule');
    const condition = { field: 'crawl_status', op: 'like', value: 'x' };
    expect(checkJson(JSON.stringify(condition), conditionSchema).problems).not.toEqual([]);
    const error = await refusal(memberCrm.call('save_qualification_rules', { p_campaign_id: campaignId, p_rules: [{ condition, stage_key: 'dead' }] }));
    expect(error.userMessage).toBe('The condition is not valid.');
  });
});

describe('templates, sequence and preview', () => {
  it('saves versions, activates an older one and drafts what the preview shows', async () => {
    const templates = memberCrm.run(() => useTemplates());
    const first = await memberCrm.call('save_template', { p_values: { key: 'intro', subject: 'Hi {{name}}', body: 'Old' } });
    await memberCrm.call('save_template', { p_values: { key: 'intro', subject: 'Hello {{ name }}', body: 'Dear {{full_name}}, {{brand_name}} by {{sender_name}}' } });
    await expect.poll(() => templates.families.value.find((f) => f.key === 'intro')?.versions.length).toBe(2);
    expect(templates.families.value.find((f) => f.key === 'intro')?.active?.version).toBe(2);
    expect(templates.families.value.find((f) => f.key === 'intro')?.versions[0]?.placeholders).toEqual(['brand_name', 'full_name', 'name', 'sender_name']);

    const activate = memberCrm.run(() => useAction('activate_template'));
    await activate.run({ p_id: first });
    await expect.poll(() => templates.families.value.find((f) => f.key === 'intro')?.active?.version).toBe(1);
    await activate.run({ p_id: templates.families.value.find((f) => f.key === 'intro')?.versions[0]?.id as string });
    await expect.poll(() => templates.families.value.find((f) => f.key === 'intro')?.active?.version).toBe(2);

    const campaignId = await newCampaign('Sequence');
    const steps = memberCrm.run(() => useSequenceSteps(campaignId));
    const rows = [
      { id: null, channel: 'email' as const, delay_days: '0', template_key: 'intro', template_id: null },
      { id: null, channel: 'call' as const, delay_days: '3', template_key: '', template_id: null },
    ];
    await memberCrm.call('save_sequence_steps', { p_campaign_id: campaignId, p_steps: stepsPayload(rows, templates.families.value) });
    await expect.poll(() => steps.rows.value.length).toBe(2);
    expect(stepsToDraft(steps.rows.value, templates.rows.value).map(({ id: _id, template_id: _t, ...rest }) => rest)).toEqual(
      rows.map(({ id: _id, template_id: _t, ...rest }) => rest),
    );

    const company = await memberCrm.call('upsert_company', { p_values: { name: 'Preview Ltd' } });
    await memberCrm.call('pick_contact', { p_company_id: company, p_email: 'bea@preview.example', p_name: 'Bea Preview' });
    const [enrollment] = await memberCrm.call('enroll', { p_campaign_id: campaignId, p_company_ids: [company] });
    const preview = memberCrm.run(() => useLeadPreview(enrollment as string));
    await expect.poll(() => preview.values.value.sender_name).toBe('Anna');
    expect(preview.values.value.brand_name).toBeUndefined();
    const refused = await refusal(memberCrm.call('draft_message', { p_enrollment_id: enrollment as string }));
    expect(refused.details).toBe('brand_name');

    await memberCrm.call('set_fields', { p_entity: 'company', p_id: company, p_values: { brand_name: 'Preview' } });
    await expect.poll(() => preview.values.value.brand_name).toBe('Preview');
    const active = templates.families.value.find((f) => f.key === 'intro')?.active;
    const text = (template: string) => fillTemplate(template, preview.values.value).map((part) => ('text' in part ? part.text : part.value)).join('');
    const messageId = await memberCrm.call('draft_message', { p_enrollment_id: enrollment as string });
    const { data } = await memberCrm.crm.client.supabase.from('inbox').select('subject,body').eq('id', messageId).single();
    expect(data).toEqual({ subject: text(active?.subject ?? ''), body: text(active?.body ?? '') });
  });
});

describe('JSON config against the server', () => {
  it('a scrape profile the schema accepts can still be refused, and shows the mapped error', async () => {
    const config = { crawl: { max_pages: 5, preferred_budget: 5 } };
    expect(checkJson(JSON.stringify(config), scrapeProfileConfigSchema).problems).toEqual([]);
    const save = memberCrm.run(() => useAction('save_scrape_profile'));
    const error = await refusal(save.run({ p_values: { name: 'tight', config } }));
    expect(error.userMessage).toBe('The scrape profile settings are not valid.');
    expect(error.details).toBe('preferred_budget');
  });

  it('a scrape profile the schema refuses is refused by the server too', async () => {
    const config = { crawl: { max_page: 5 } };
    expect(checkJson(JSON.stringify(config), scrapeProfileConfigSchema).problems.map((p) => p.message)).toEqual(['crawl: Unknown key "max_page".']);
    const error = await refusal(memberCrm.call('save_scrape_profile', { p_values: { name: 'typo', config } }));
    expect(error.reason).toBe('invalid_profile_config');
  });

  it('secret references on a profile are for the owner only', async () => {
    const ref = await ownerCrm.call('store_secret', { p_kind: 'profile', p_key: 'proxy', p_value: 'http://proxy.example:3128' });
    const error = await refusal(memberCrm.call('save_scrape_profile', { p_values: { name: 'proxied', secret_refs: { proxy_url: ref } } }));
    expect(error.kind).toBe('forbidden');
    await ownerCrm.call('save_scrape_profile', { p_values: { name: 'proxied', secret_refs: { proxy_url: ref } } });
  });

  it('a signal saves, backfills nothing without stored crawls, and refuses a wrong value', async () => {
    const id = await memberCrm.call('save_signal', { p_values: { name: 'has_chat', field_key: 'has_chat', kind: 'contains_any', value: ['tawk.to'], target: 'html' } });
    expect(await memberCrm.call('backfill_signal', { p_signal_id: id })).toBe(0);
    const error = await refusal(memberCrm.call('save_signal', { p_values: { id, kind: 'contains_any', value: 'tawk.to' } }));
    expect(error.userMessage).toBe('The signal value does not fit its kind.');
  });

  it('workspace settings: the owner saves and clears keys, members are refused', async () => {
    const current = ownerCrm.run(() => useCurrentWorkspace());
    await expect.poll(() => current.row.value?.id).toBe(workspace);
    const update = ownerCrm.run(() => useAction('update_workspace_settings'));
    await update.run({ p_values: workspaceSettingsChange(current.row.value?.settings, { ...(current.row.value?.settings as object), recrawl_after_days: 30 }) });
    await expect.poll(() => (current.row.value?.settings as { recrawl_after_days?: number }).recrawl_after_days).toBe(30);
    const packs = (current.row.value?.settings as { packs?: unknown }).packs;
    await update.run({ p_values: workspaceSettingsChange(current.row.value?.settings, {}) });
    await expect.poll(() => current.row.value?.settings).toEqual({ packs });
    expect(memberCrm.run(() => useAction('update_workspace_settings')).allowed.value).toBe(false);
  });

  it('do-not-contact: members add, only the owner lifts', async () => {
    const list = memberCrm.run(() => useSuppressions());
    const id = await memberCrm.call('add_suppression', { p_kind: 'domain', p_value: 'https://www.blocked.example/x', p_reason: 'asked' });
    await expect.poll(() => list.rows.value.map((r) => r.value)).toContain('blocked.example');
    expect(memberCrm.run(() => useAction('remove_suppression')).allowed.value).toBe(false);
    const ownerList = ownerCrm.run(() => useSuppressions());
    await expect.poll(() => ownerList.rows.value.length).toBe(1);
    await ownerCrm.call('remove_suppression', { p_id: id });
    await expect.poll(() => ownerList.rows.value.length).toBe(0);
  });
});

describe('outcome reasons in the campaign view', () => {
  it('are written into a fresh read of the view and keep the saved presets', async () => {
    const id = await newCampaign('Reasons');
    const presets = [{ name: 'Triage', columns: ['company_name', 'crawl_status'] }];
    await ownerCrm.call('update_campaign', { p_id: id, p_values: { view: { presets } } });
    const view = memberCrm.run(() => useCampaignView(id));
    await expect.poll(() => view.campaign.value?.id).toBe(id);
    const reasons = outcomeReasonsValue([{ stage_key: 'disqualified', title: 'Why?', label: '', required: true, choices: 'Too small\nNo shop' }]);
    await view.write('outcome_reasons', reasons);
    const campaign = ownerCrm.run(() => useCampaign(id));
    await expect.poll(() => campaign.row.value?.view).toEqual({ presets, outcome_reasons: { disqualified: { title: 'Why?', required: true, choices: ['Too small', 'No shop'] } } });
  });
});

describe('config round trips through the draft helpers', () => {
  it('an enricher without a condition is created and updated', async () => {
    const draft = { ...enricherToDraft(null), name: 'No condition', config: { provider: 'anthropic_claude', model: 'm', system_prompt: 's', user_template: 'u', response_schema: { type: 'object' } } };
    const id = await memberCrm.call('save_enricher', { p_values: enricherValues(draft, null) });
    const enrichers = memberCrm.run(() => useEnrichers());
    await expect.poll(() => enrichers.rows.value.find((e) => e.id === id)?.condition).toBeNull();
    const row = enrichers.rows.value.find((e) => e.id === id) ?? null;
    await memberCrm.call('save_enricher', { p_values: enricherValues({ ...enricherToDraft(row), enabled: false }, id) });
    await expect.poll(() => enrichers.rows.value.find((e) => e.id === id)?.enabled).toBe(false);
  });

  it('a profile edited by a member keeps the owner\'s secret references', async () => {
    const ref = await ownerCrm.call('store_secret', { p_kind: 'profile', p_key: 'kept', p_value: 'http://proxy.example:3128' });
    const id = await ownerCrm.call('save_scrape_profile', { p_values: { name: 'kept-secret', secret_refs: { proxy_url: ref } } });
    const profiles = memberCrm.run(() => useScrapeProfiles());
    await expect.poll(() => profiles.rows.value.find((p) => p.id === id)?.secret_names).toEqual(['proxy_url']);
    const draft = { ...scrapeProfileToDraft(profiles.rows.value.find((p) => p.id === id) ?? null), config: { crawl: { max_pages: 40 } } };
    await memberCrm.call('save_scrape_profile', { p_values: scrapeProfileValues(draft, id, false) });
    await expect.poll(() => profiles.rows.value.find((p) => p.id === id)?.config).toEqual({ crawl: { max_pages: 40 } });
    expect(profiles.rows.value.find((p) => p.id === id)?.secret_names).toEqual(['proxy_url']);
  });

  it('the first profile of a fresh workspace becomes its default', async () => {
    const fresh = sandbox.workspace('Fresh', owner);
    const crm = await signedInCrm(owner, fresh, apps);
    const draft = { ...scrapeProfileToDraft(null, true), name: 'first' };
    const id = await crm.call('save_scrape_profile', { p_values: scrapeProfileValues(draft, null, true) });
    const profiles = crm.run(() => useScrapeProfiles());
    await expect.poll(() => profiles.rows.value.map((p) => [p.id, p.is_default])).toEqual([[id, true]]);
  });

  it('a member edits a signed webhook without touching its address or secret', async () => {
    const ref = await ownerCrm.call('store_secret', { p_kind: 'webhook', p_key: 'signed', p_value: 'whsec_AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA=' });
    const id = await ownerCrm.call('save_webhook', { p_values: { event: 'deal.closed', url: 'https://hooks.example.com/won', secret_ref: ref } });
    const webhooks = memberCrm.run(() => useWebhooks());
    await expect.poll(() => webhooks.rows.value.find((w) => w.id === id)?.has_secret).toBe(true);
    const draft = { ...webhookToDraft(webhooks.rows.value.find((w) => w.id === id) ?? null), filter: { field: 'won', op: 'eq', value: true } };
    await memberCrm.call('save_webhook', { p_values: webhookValues(draft, id, false) });
    await expect.poll(() => webhooks.rows.value.find((w) => w.id === id)?.filter).toEqual({ field: 'won', op: 'eq', value: true });
    expect(webhooks.rows.value.find((w) => w.id === id)).toMatchObject({ url: 'https://hooks.example.com/won', has_secret: true });
  });
});

describe('hand-written JSON schemas agree with the server', () => {
  const accepted = (value: Json, schema: JsonSchema) => checkJson(JSON.stringify(value), schema).problems.length === 0;
  const serverAccepts = (promise: Promise<unknown>) => promise.then(
    () => true,
    () => false,
  );

  it('enricher settings: what the schema accepts is saved, a missing provider is refused by both', async () => {
    const good = { provider: 'anthropic_claude', model: 'm', system_prompt: 's', user_template: 'u', response_schema: { type: 'object' } };
    const bad = { model: 'm' };
    expect(accepted(good, enricherConfigSchema)).toBe(true);
    expect(await serverAccepts(memberCrm.call('save_enricher', { p_values: { kind: 'ai_prompt', name: 'Schema agrees', config: good } }))).toBe(true);
    expect(accepted(bad, enricherConfigSchema)).toBe(false);
    const error = await refusal(memberCrm.call('save_enricher', { p_values: { kind: 'ai_prompt', name: 'Schema refuses', config: bad } }));
    expect(error.reason).toBe('enricher_provider_required');
  });

  it('signal values: the schema and the server accept and refuse the same values per kind', async () => {
    const values: Json[] = ['tawk.to', '', ['tawk.to'], [], [''], ['a', 3], 7];
    for (const kind of SIGNAL_KINDS) {
      for (const [index, value] of values.entries()) {
        const server = await serverAccepts(memberCrm.call('save_signal', { p_values: { name: `agree_${kind}_${index}`, field_key: `agree_${kind}_${index}`, kind, value, target: 'html' } }));
        expect({ kind, value, server }).toEqual({ kind, value, server: accepted(value, signalValueSchema(kind)) });
      }
    }
  });

  it('webhooks: every event the editor offers is saved, an unknown one is refused', async () => {
    for (const event of WEBHOOK_EVENTS) {
      expect(await serverAccepts(memberCrm.call('save_webhook', { p_values: { event, url: 'https://hooks.example.com/agree', filter: {}, options: {} } }))).toBe(true);
    }
    const error = await refusal(memberCrm.call('save_webhook', { p_values: { event: 'company.renamed', url: 'https://hooks.example.com/agree' } }));
    expect(error.reason).toBe('unknown_event');
  });

  it('workspace settings: the schema and the server accept and refuse the same changes', async () => {
    const changes: Json[] = [{ recrawl_after_days: 30 }, { recrawl_after_days: 0 }, { recrawl_after_days: 2.5 }, { ingest_per_minute: null }, { surprise: 1 }, { ingest_campaign_id: 'not-a-uuid' }];
    for (const change of changes) {
      const server = await serverAccepts(ownerCrm.call('update_workspace_settings', { p_values: change }));
      expect({ change, server }).toEqual({ change, server: accepted(change, workspaceSettingsSchema) });
    }
  });
});
