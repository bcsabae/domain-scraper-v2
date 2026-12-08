import { claimOwnJobs } from './claims.mjs';
import { crawlJobResult, crawlRunValues, qualifierValues, registryData, registryFailure, registryJobResult } from './results.mjs';

async function queuedJobIds(user, companies, filter) {
  const companyIds = companies.map((company) => company.id);
  const jobs = await user.read('jobs', (q) => filter(q.eq('status', 'queued').in('company_id', companyIds)));
  return jobs.map((job) => job.id);
}

function companyIndex(companies) {
  return new Map(companies.map((company) => [company.id, company]));
}

async function failJob(worker, holder, job, reason) {
  await worker.call('fail_job', { p_job_id: job.id, p_worker: holder, p_error: reason, p_retry: false });
}

async function completeJob(worker, holder, job, result) {
  await worker.call('complete_job', { p_job_id: job.id, p_worker: holder, p_result: result });
}

async function processCrawl({ worker, holder, random, signalNames }, job, company) {
  if (company.crawlFailure) return failJob(worker, holder, job, company.crawlFailure);
  const values = crawlRunValues(random, company, signalNames, new Date());
  const runId = await worker.call('save_crawl_run', { p_job_id: job.id, p_worker: holder, p_values: values });
  return completeJob(worker, holder, job, crawlJobResult(runId, values));
}

async function processQualifier({ worker, holder, random }, job, company) {
  return completeJob(worker, holder, job, qualifierValues(random, company));
}

async function processRegistry({ worker, holder, random }, job, company) {
  if (company.registry === 'failed') return failJob(worker, holder, job, registryFailure(company));
  const data = registryData(random, company);
  await worker.call('save_registry_result', { p_job_id: job.id, p_worker: holder, p_data: data });
  return completeJob(worker, holder, job, registryJobResult(data));
}

async function runJobs(run, { kind, companies, filter, process }) {
  const jobIds = await queuedJobIds(run.user, companies, filter);
  const jobs = await claimOwnJobs({ worker: run.worker, holder: run.holder, workspaceId: run.workspaceId, kind, jobIds });
  const byId = companyIndex(companies);
  for (const job of jobs) await process(run, job, byId.get(job.company_id));
  return jobs.length;
}

async function enricherId(user, kind) {
  const enricher = (await user.read('enrichers')).find((row) => row.kind === kind && row.enabled);
  if (!enricher) throw new Error(`No enabled ${kind} enricher in the Demo workspace.`);
  return enricher.id;
}

export async function processBatch(run, companies) {
  const crawled = await runJobs(run, { kind: 'crawl', companies, filter: (q) => q.eq('kind', 'crawl'), process: processCrawl });
  const qualifierId = await enricherId(run.user, 'ai_prompt');
  const qualified = await runJobs(run, {
    kind: 'enrich',
    companies: companies.filter((company) => company.ai === 'done'),
    filter: (q) => q.eq('enricher_id', qualifierId),
    process: processQualifier,
  });
  const registryId = await enricherId(run.user, 'registry');
  const looked = await runJobs(run, {
    kind: 'registry',
    companies: companies.filter((company) => company.registry !== null),
    filter: (q) => q.eq('enricher_id', registryId),
    process: processRegistry,
  });
  return { crawled, qualified, looked };
}
