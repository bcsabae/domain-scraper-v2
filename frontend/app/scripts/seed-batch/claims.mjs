import { requireUuids, runSql } from './stack.mjs';

const LEASE_SECONDS = 600;

const RAISE_PRIORITY_SQL = `
update core.jobs
set priority = (
  select coalesce(max(j.priority), 0) + 1 from core.jobs j
  where j.workspace_id = :'workspace_id' and j.kind = :'kind' and j.status = 'queued'
)
where workspace_id = :'workspace_id' and kind = :'kind' and status = 'queued' and id = any (:'job_ids'::uuid[]);
`;

function raisePriority(workspaceId, kind, jobIds) {
  requireUuids([workspaceId, ...jobIds]);
  runSql(RAISE_PRIORITY_SQL, { workspace_id: workspaceId, kind, job_ids: `{${jobIds.join(',')}}` });
}

export async function claimOwnJobs({ worker, holder, workspaceId, kind, jobIds }) {
  if (jobIds.length === 0) return [];
  raisePriority(workspaceId, kind, jobIds);
  const claimed = await worker.call('claim_jobs', { p_kinds: [kind], p_n: jobIds.length, p_worker: holder, p_lease_seconds: LEASE_SECONDS });
  const own = new Set(jobIds);
  const foreign = claimed.filter((job) => !own.has(job.id));
  for (const job of foreign) await worker.call('release_job', { p_job_id: job.id, p_worker: holder });
  const mine = claimed.filter((job) => own.has(job.id));
  if (mine.length !== jobIds.length) throw new Error(`claimed ${mine.length} of ${jobIds.length} ${kind} jobs; is another worker running for this workspace?`);
  return mine;
}
