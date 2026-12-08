import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { signIn, workspaceApi, workspaceIdByName } from './seed-batch/api.mjs';
import { createDemoCampaign } from './seed-batch/campaign.mjs';
import { fakeCompanies } from './seed-batch/companies.mjs';
import { identifierSource } from './seed-batch/identifiers.mjs';
import { seededRandom } from './seed-batch/random.mjs';
import { reportBatch } from './seed-batch/report.mjs';
import { readEnvFile, stackStatus } from './seed-batch/stack.mjs';
import { ensureWorkerLogin } from './seed-batch/workerLogin.mjs';
import { processBatch } from './seed-batch/workerRun.mjs';

const DEMO_WORKSPACE = 'Demo';
const ENV_PATH = fileURLToPath(new URL('../.env.demo.local', import.meta.url));
const V2_DIR = fileURLToPath(new URL('../../..', import.meta.url));

function pad(value) {
  return String(value).padStart(2, '0');
}

function campaignName(now) {
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `Demo batch ${date} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

function runTag(now) {
  return `${now.getTime().toString(36).slice(-5)}${randomBytes(2).toString('hex')}`;
}

async function takenIdentifiers(user) {
  const companies = await user.read('companies', (q) => q.select('tax_no, reg_no'));
  return [
    new Set(companies.map((company) => company.tax_no).filter(Boolean)),
    new Set(companies.map((company) => company.reg_no).filter(Boolean)),
  ];
}

function companyValues(company) {
  return {
    name: company.name,
    country: 'HU',
    brand_name: company.brand,
    address: company.address,
    ...(company.phone ? { phone: company.phone } : {}),
  };
}

async function addCompanies(user, campaignId, companies) {
  for (const company of companies) {
    const presences = company.domain ? [{ kind: 'domain', url: company.domain }] : [];
    company.id = await user.call('upsert_company', { p_values: companyValues(company), p_presences: presences });
  }
  await user.call('enroll', { p_campaign_id: campaignId, p_company_ids: companies.map((company) => company.id), p_source: 'import' });
}

async function signalNames(user) {
  return (await user.read('signals', (q) => q.eq('enabled', true))).map((signal) => signal.name);
}

function demoCredentials(env) {
  if (env.DEMO_EMAIL && env.DEMO_PASSWORD) return { email: env.DEMO_EMAIL, password: env.DEMO_PASSWORD };
  console.error('Put DEMO_EMAIL and DEMO_PASSWORD of the Demo workspace owner into app/.env.demo.local first.');
  process.exit(64);
}

async function main() {
  const env = readEnvFile(ENV_PATH);
  const demo = demoCredentials(env);
  const status = stackStatus(V2_DIR);
  const userClient = await signIn(status.API_URL, status.ANON_KEY, demo.email, demo.password);
  const workspaceId = await workspaceIdByName(userClient, DEMO_WORKSPACE);
  const user = workspaceApi(userClient, workspaceId);
  const login = await ensureWorkerLogin({ envPath: ENV_PATH, env, status, workspaceId });
  if (login.created) console.log(`Created the worker login ${login.email} (saved in app/.env.demo.local).`);
  const worker = workspaceApi(await signIn(status.API_URL, status.ANON_KEY, login.email, login.password), workspaceId);

  const now = new Date();
  const tag = runTag(now);
  const random = seededRandom(tag);
  const [taxNumbers, regNumbers] = await takenIdentifiers(user);
  const companies = fakeCompanies(random, identifierSource(random, taxNumbers, regNumbers), tag);
  const name = campaignName(now);
  const campaign = { id: await createDemoCampaign(user, name), name };

  const queuedLater = companies.filter((company) => company.outcome === 'still_queued');
  const processedNow = companies.filter((company) => company.outcome !== 'still_queued');
  await addCompanies(user, campaign.id, processedNow);
  const run = { user, worker, workspaceId, random, holder: `demo-seed:${tag}`, signalNames: await signalNames(user) };
  const processed = await processBatch(run, processedNow);
  console.log(`Worker jobs: ${processed.crawled} crawl, ${processed.qualified} AI qualifier, ${processed.looked} registry.`);
  await addCompanies(user, campaign.id, queuedLater);

  const rows = await user.read('campaign_board', (q) => q.eq('campaign_id', campaign.id));
  if (!reportBatch(campaign, companies, rows)) process.exit(1);
}

await main();
