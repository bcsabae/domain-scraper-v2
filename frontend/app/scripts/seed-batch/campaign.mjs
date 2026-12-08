const SENDER = { login: 'sales@agency.example', email: 'sales@agency.example', displayName: 'Sam Sales' };
const TEMPLATE = {
  key: 'first_touch',
  subject: 'Quick idea for {{brand_name}}',
  body: 'Dear {{greeting_name}},\n\nI looked at {{brand_name}} and have a short idea about your order handling.\n\nDo you have 15 minutes next week?\n\n{{sender_name}}',
};

export const TRIAGE_RULES = [
  { condition: { field: 'crawl_status', op: 'in', value: ['failed', 'empty'] }, stage_key: 'dead', outcome_reason: 'no pages / blocked' },
  {
    condition: {
      all: [
        { field: 'crawl_status', op: 'eq', value: 'done' },
        { field: 'tax_no', op: 'exists' },
        { field: 'reg_no', op: 'exists' },
        { any: [{ field: 'webshop_engine', op: 'exists' }, { field: 'has_webshop_cart', op: 'eq', value: true }] },
      ],
    },
    stage_key: 'strong',
  },
  { condition: { field: 'crawl_status', op: 'eq', value: 'done' }, stage_key: 'needs_check', outcome_reason: 'missing data' },
];

const OUTCOME_REASONS = {
  disqualified: { title: 'Why disqualify?', required: true, choices: ['Too small', 'No online shop', 'Already a client'] },
  alternative_services: { title: 'What would fit instead?', label: 'Note' },
};

async function outreachPipeline(user) {
  const pipeline = (await user.read('pipelines')).find((row) => row.kind === 'outreach');
  if (!pipeline) throw new Error('No outreach pipeline: install the hu-webshop pack into the Demo workspace first.');
  return pipeline;
}

async function senderIdentity(user) {
  const [existing] = await user.read('sender_identities', (q) => q.order('created_at'));
  if (existing) return existing.id;
  const account = await user.call('save_mail_account', { p_provider: 'gmail', p_login_email: SENDER.login });
  return user.call('save_sender_identity', { p_values: { mail_account_id: account, email: SENDER.email, display_name: SENDER.displayName } });
}

async function template(user) {
  const active = await user.read('templates', (q) => q.eq('active', true).eq('channel', 'email').order('created_at'));
  const existing = active.find((row) => row.key === TEMPLATE.key) ?? active[0];
  if (existing) return existing.id;
  return user.call('save_template', { p_values: TEMPLATE });
}

export async function createDemoCampaign(user, name) {
  const pipeline = await outreachPipeline(user);
  const id = await user.call('create_campaign', {
    p_values: {
      name,
      pipeline_id: pipeline.id,
      sender_identity_id: await senderIdentity(user),
      default_send_mode: 'draft_only',
      view: { outcome_reasons: OUTCOME_REASONS },
    },
  });
  await user.call('save_qualification_rules', { p_campaign_id: id, p_rules: TRIAGE_RULES });
  await user.call('save_sequence_steps', { p_campaign_id: id, p_steps: [{ channel: 'email', template_id: await template(user) }] });
  return id;
}
