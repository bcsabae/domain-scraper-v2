import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const env = Object.fromEntries(
  readFileSync(fileURLToPath(new URL('../.env.local', import.meta.url)), 'utf8')
    .split('\n')
    .filter((line) => line.includes('='))
    .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
);

const { SEED_EMAIL: email, SEED_PASSWORD: password } = process.env;
if (!email || !password) {
  console.error('usage: SEED_EMAIL=<login> SEED_PASSWORD=<password> node playground/scripts/seed.mjs   (run npm run dev once first)');
  process.exit(64);
}

const supabase = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { db: { schema: 'api_v1' }, auth: { persistSession: false } });

async function call(name, args) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message} ${error.details ?? ''}`);
  return data;
}

async function read(view, query = (q) => q) {
  const { data, error } = await query(supabase.from(view).select('*'));
  if (error) throw new Error(`${view}: ${error.message}`);
  return data;
}

const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
if (signInError) throw new Error(signInError.message);

const pipeline = (await read('pipelines')).find((p) => p.kind === 'outreach');
if (!pipeline) throw new Error('No outreach pipeline: install the hu-webshop pack into this workspace first.');

const account = await call('save_mail_account', { p_provider: 'gmail', p_login_email: 'sales@agency.example' });
const sender = await call('save_sender_identity', { p_values: { mail_account_id: account, email: 'sales@agency.example', display_name: 'Sam Sales' } });
const template = await call('save_template', {
  p_values: { key: 'first_touch', subject: 'Quick idea for {{brand_name}}', body: 'Dear {{greeting_name}},\n\nI looked at {{brand_name}} and have a short idea about your order handling.\n\nDo you have 15 minutes next week?\n\n{{sender_name}}' },
});
const campaign = await call('create_campaign', {
  p_values: { name: `Demo campaign ${new Date().toISOString().slice(0, 16)}`, pipeline_id: pipeline.id, sender_identity_id: sender, default_send_mode: 'draft_only' },
});
await call('save_sequence_steps', { p_campaign_id: campaign, p_steps: [{ channel: 'email', template_id: template }] });
await call('update_campaign', {
  p_id: campaign,
  p_values: {
    view: {
      outcome_reasons: {
        disqualified: { title: 'Why disqualify?', required: true, choices: ['Too small', 'No online shop', 'Already a client'] },
        alternative_services: { title: 'What would fit instead?', label: 'Note' },
      },
    },
  },
});

const companies = [
  { name: 'Nordic Garden Supplies Ltd.', domain: 'nordic-garden.example', stage: 'strong', fields: { brand_name: 'Nordic Garden', greeting_name: 'Erik', revenue: 184000000, employees: 12 }, contact: ['erik@nordic-garden.example', 'Erik Lund'] },
  { name: 'Bright Kitchenware Co.', domain: 'brightkitchen.example', stage: 'strong', fields: { brand_name: 'Bright Kitchen', revenue: 52000000, employees: 6 } },
  { name: 'Tiny Tea House', domain: 'tinytea.example', stage: 'needs_check', fields: { brand_name: 'Tiny Tea' } },
  { name: 'A Very Long Company Name For Testing Truncation In Tables Incorporated', domain: 'very-long-company-name-for-testing.example', stage: 'needs_check', fields: {} },
  { name: 'Parked Domain Holdings', domain: 'parked-domain.example', stage: 'dead', fields: {} },
  { name: 'Cycle Parts Online', domain: 'cycleparts.example', stage: 'qualified', fields: { brand_name: 'CycleParts', greeting_name: 'Anna', revenue: 310000000, employees: 25 }, contact: ['anna@cycleparts.example', 'Anna Kovacs'] },
  { name: 'Pet Food Direct', domain: 'petfood-direct.example', stage: 'qualified', fields: { brand_name: 'PetFood Direct', greeting_name: 'Peter' }, contact: ['peter@petfood-direct.example', 'Peter Varga'] },
  { name: 'Outdoor Gear Store', domain: 'outdoorgear.example', stage: 'contacted', fields: { brand_name: 'Outdoor Gear', greeting_name: 'Mia', revenue: 98000000 }, contact: ['mia@outdoorgear.example', 'Mia Toth'] },
];

const enrollments = [];
for (const company of companies) {
  const id = await call('upsert_company', { p_values: { name: company.name, ...company.fields }, p_presences: [{ kind: 'domain', url: company.domain }] });
  if (company.contact) await call('pick_contact', { p_company_id: id, p_email: company.contact[0], p_name: company.contact[1] });
  const [enrollment] = await call('enroll', { p_campaign_id: campaign, p_company_ids: [id] });
  await call('move_stage', { p_enrollment_id: enrollment, p_stage_key: company.stage });
  enrollments.push({ ...company, id, enrollment });
}

for (const lead of enrollments.filter((l) => l.stage === 'qualified')) await call('draft_message', { p_enrollment_id: lead.enrollment });
await call('add_note', { p_subject: { company_id: enrollments[0].id }, p_text: 'Called, interested. Call back after the holidays.' });
const contacted = enrollments.find((l) => l.stage === 'contacted');
await call('create_deal', { p_enrollment_id: contacted.enrollment, p_company_id: contacted.id, p_values: { name: 'Outdoor Gear: order handling', value: 1200000, currency: 'HUF' } }).catch((error) => console.warn(`deal skipped: ${error.message}`));

console.log(`Seeded campaign ${campaign} with ${enrollments.length} leads.`);
