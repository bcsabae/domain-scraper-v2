const EXPECTED_CRAWL = {
  no_website: 'not crawled',
  still_queued: 'queued',
  crawl_job_failed: 'job failed',
  empty: 'empty',
  blocked: 'failed',
  deadline: 'failed',
};
const BUSY = new Set(['queued', 'running']);
const FAILED = new Set(['failed', 'dead']);
const NONE = 'none';

function crawlStateOf(row) {
  const job = row.latest_jobs?.crawl;
  if (job && BUSY.has(job.status)) return 'queued';
  if (job && FAILED.has(job.status) && (!row.crawl_finished_at || job.updated_at > row.crawl_finished_at)) return 'job failed';
  return row.crawl_status ?? 'not crawled';
}

function enrichmentStatus(row, kind) {
  return Object.values(row.latest_enrichments ?? {}).find((job) => job.kind === kind)?.status ?? NONE;
}

function actualOf(row) {
  return {
    stage: row.stage_key,
    crawl: crawlStateOf(row),
    registry: enrichmentStatus(row, 'registry'),
    qualifier: enrichmentStatus(row, 'ai_prompt'),
  };
}

function expectedOf(company) {
  return {
    stage: company.expectedStage,
    crawl: EXPECTED_CRAWL[company.outcome] ?? 'done',
    registry: company.registry ?? NONE,
    qualifier: company.ai ?? NONE,
  };
}

function countBy(items, key) {
  return items.reduce((counts, item) => ({ ...counts, [item[key]]: (counts[item[key]] ?? 0) + 1 }), {});
}

function mismatches(companies, rows) {
  const byCompany = new Map(rows.map((row) => [row.company_id, actualOf(row)]));
  return companies.flatMap((company) => {
    const expected = expectedOf(company);
    const actual = byCompany.get(company.id) ?? {};
    return Object.keys(expected)
      .filter((key) => expected[key] !== actual[key])
      .map((key) => `${company.name}: ${key} is ${actual[key] ?? 'missing'}, expected ${expected[key]}`);
  });
}

function printCounts(title, counts) {
  console.log(`${title}:`);
  for (const [key, count] of Object.entries(counts).sort(([a], [b]) => a.localeCompare(b))) console.log(`  ${key.padEnd(14)} ${count}`);
}

export function reportBatch(campaign, companies, rows) {
  const actual = rows.map(actualOf);
  console.log(`Campaign ${campaign.id}`);
  console.log(`Name     ${campaign.name}`);
  console.log(`Leads    ${rows.length}`);
  printCounts('Per stage', countBy(actual, 'stage'));
  printCounts('Per crawl status', countBy(actual, 'crawl'));
  printCounts('Registry lookup', countBy(actual, 'registry'));
  printCounts('AI qualifier', countBy(actual, 'qualifier'));
  const problems = [...(rows.length === companies.length ? [] : [`board has ${rows.length} leads, expected ${companies.length}`]), ...mismatches(companies, rows)];
  for (const problem of problems) console.error(`MISMATCH ${problem}`);
  return problems.length === 0;
}
