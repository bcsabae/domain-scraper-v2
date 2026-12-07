import { render, screen } from '@testing-library/vue';
import { EditorView } from '@codemirror/view';
import type { Component } from 'vue';
import type { Role } from '@crm/core';
import { mockCrm, type RpcHandler, type ViewRows } from '../mockCrm';

export const ids = {
  outreach: '00000000-0000-4000-8000-000000000001',
  sales: '00000000-0000-4000-8000-000000000002',
  sender: '00000000-0000-4000-8000-000000000003',
  profile: '00000000-0000-4000-8000-000000000004',
  campaign: '00000000-0000-4000-8000-000000000005',
  lead: '00000000-0000-4000-8000-000000000006',
  company: '00000000-0000-4000-8000-000000000007',
  contact: '00000000-0000-4000-8000-000000000008',
  templateV1: '00000000-0000-4000-8000-000000000009',
  templateV2: '00000000-0000-4000-8000-000000000010',
  step: '00000000-0000-4000-8000-000000000011',
  signal: '00000000-0000-4000-8000-000000000012',
  webhook: '00000000-0000-4000-8000-000000000013',
  enricher: '00000000-0000-4000-8000-000000000014',
  suppression: '00000000-0000-4000-8000-000000000015',
} as const;

const stamp = { created_at: '2026-12-01T09:00:00Z', updated_at: '2026-12-01T09:00:00Z' };

const stage = (key: string, label: string, position: number, extra: Record<string, unknown> = {}) => ({
  id: `stage-${key}`,
  pipeline_id: ids.outreach,
  key,
  label,
  position,
  kind: 'open',
  is_automatic: false,
  ...stamp,
  ...extra,
});

export const views: ViewRows = {
  pipelines: [
    { id: ids.outreach, name: 'Outreach', kind: 'outreach', ...stamp },
    { id: ids.sales, name: 'Sales', kind: 'sales', ...stamp },
  ],
  stages: [
    stage('new', 'New', 0),
    stage('strong', 'Strong', 1, { is_automatic: true }),
    stage('contacted', 'Contacted', 2),
    stage('replied', 'Replied', 3),
    stage('dead', 'Dead', 4, { kind: 'lost', is_automatic: true }),
  ],
  sender_identities: [
    { id: ids.sender, email: 'anna@agency.example', display_name: 'Anna', connected: true, login_email: 'anna@agency.example', mail_account_id: 'm1', provider: 'gmail', signature_html: null, ...stamp },
  ],
  scrape_profiles: [{ id: ids.profile, name: 'default', is_default: true, config: { crawl: { max_pages: 30 } }, secret_names: ['proxy_url'], ...stamp }],
  campaigns: [
    {
      id: ids.campaign,
      name: 'Spring outreach',
      status: 'active',
      pipeline_id: ids.outreach,
      sender_identity_id: ids.sender,
      scrape_profile_id: null,
      default_send_mode: 'draft_only',
      view: { presets: [{ name: 'Mine', columns: ['company_name'] }], outcome_reasons: { dead: { title: 'Why dead?', choices: ['Parked domain'] } } },
      settings: { stage_on_sent: 'contacted' },
      archived_at: null,
      ...stamp,
    },
  ],
  qualification_rules: [
    { id: 'rule-1', campaign_id: ids.campaign, position: 0, condition: { field: 'crawl_status', op: 'in', value: ['failed', 'empty'] }, stage_id: 'stage-dead', outcome_reason: 'no pages', ...stamp },
    {
      id: 'rule-2',
      campaign_id: ids.campaign,
      position: 1,
      condition: { all: [{ field: 'crawl_status', op: 'eq', value: 'done' }, { any: [{ field: 'engine', op: 'exists' }] }] },
      stage_id: 'stage-strong',
      outcome_reason: null,
      ...stamp,
    },
  ],
  templates: [
    { id: ids.templateV2, key: 'first-touch', version: 2, active: true, channel: 'email', subject: 'Hello {{name}}', body: 'Dear {{full_name}},\nabout {{brand}}.\n{{sender_name}}', placeholders: ['brand', 'full_name', 'name', 'sender_name'], ...stamp },
    { id: ids.templateV1, key: 'first-touch', version: 1, active: false, channel: 'email', subject: 'Hi {{name}}', body: 'Old text', placeholders: ['name'], ...stamp },
  ],
  sequence_steps: [{ id: ids.step, campaign_id: ids.campaign, position: 0, channel: 'email', delay_days: 0, template_id: ids.templateV1, ...stamp }],
  field_definitions: [
    { id: 'fd-1', entity: 'company', key: 'revenue', label: 'Revenue', type: 'number', options: {}, campaign_id: null, ...stamp },
    { id: 'fd-2', entity: 'company', key: 'has_cart', label: 'Cart', type: 'boolean', options: {}, campaign_id: null, ...stamp },
  ],
};

export async function renderWith(component: Component, options: { role?: Role; handler?: RpcHandler; props?: Record<string, unknown>; views?: ViewRows } = {}) {
  const { crm, calls } = await mockCrm(options.role ?? 'member', options.handler, { ...views, ...options.views });
  const result = render(component, { props: options.props ?? {}, global: { plugins: [crm] } });
  return { ...result, calls };
}

export const refuse = (message: string, details = '') => () => ({ status: 400, body: { code: '22023', message, details, hint: null } });

export function typeInto(label: string, text: string) {
  const view = EditorView.findFromDOM(screen.getByLabelText(label)) as EditorView;
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
}

export function editorText(label: string): string {
  return (EditorView.findFromDOM(screen.getByLabelText(label)) as EditorView).state.doc.toString();
}
