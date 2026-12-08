import { fireEvent, screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it } from 'vitest';
import { RouterView } from 'vue-router';
import type { Answer } from '../../packages/ui/test/mockCrm';
import { boardHandler, CAMPAIGN_ID, campaign, lead, STAGES } from '../../packages/ui/test/leads/fixtures';
import { leadsQuery, parseLeadsQuery } from '../src/campaigns/leads/leadGroups';
import { waitingTarget } from '../src/campaigns/waitingText';
import { renderInApp } from './renderInApp';

const LEADS = [
  lead(1, { company_name: 'Strong Shop' }),
  lead(2, { company_name: 'Broken Shop', stage_key: 'new', stage_label: 'New', stage_position: 0, stage_is_automatic: false, crawl_status: 'failed', crawl_error: 'run_deadline_exceeded' }),
];

function answers(board: Answer = { body: LEADS, total: LEADS.length }, stageCounts?: Record<string, number>) {
  const boardUrls: URL[] = [];
  const answer = boardHandler({
    campaigns: () => [stageCounts ? { ...campaign(), stage_counts: stageCounts } : campaign()],
    board: (call) => {
      boardUrls.push(call.url);
      return board;
    },
  });
  return { answer, boardUrls };
}

describe('campaign leads tab', () => {
  afterEach(() => sessionStorage.clear());

  it('opens a campaign on Leads, with the leads to sort and their counts', async () => {
    const { answer } = answers();
    const { router } = await renderInApp(RouterView, { path: `/campaigns/${CAMPAIGN_ID}`, rest: answer });
    expect(router.currentRoute.value.name).toBe('campaign-leads');
    expect(await screen.findByText('Strong Shop')).toBeTruthy();
    const groups = screen.getByRole('tablist', { name: 'Lead groups' });
    expect(within(groups).getByRole('tab', { name: /To sort\s*4/ }).getAttribute('aria-selected')).toBe('true');
    expect(within(groups).getByRole('tab', { name: /In progress\s*4/ })).toBeTruthy();
    expect(within(groups).getByRole('tab', { name: /Closed\s*0/ })).toBeTruthy();
    const stages = screen.getByRole('tablist', { name: 'Stages' });
    expect(within(stages).getAllByRole('tab').map((tab) => tab.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['All 4', 'New 1', 'Strong 2', 'Needs check 0', 'Dead 1']);
  });

  it('shows a failed crawl with its reason and a retry', async () => {
    const { answer } = answers();
    await renderInApp(RouterView, { path: `/campaigns/${CAMPAIGN_ID}/leads`, rest: answer });
    const row = (await screen.findByText('Broken Shop')).closest('tr') as HTMLElement;
    expect(within(row).getByText('It took too long and was stopped.')).toBeTruthy();
    expect(within(row).getByRole('button', { name: 'Retry Crawl' })).toBeTruthy();
  });

  it('says a lead has no website instead of offering a crawl, and rows do not pretend to open', async () => {
    const bare = lead(5, { company_name: 'Bare Ltd', domain: null, crawl_status: null, crawl_finished_at: null });
    const { answer } = answers({ body: [bare], total: 1 });
    await renderInApp(RouterView, { path: `/campaigns/${CAMPAIGN_ID}/leads`, rest: answer });
    const row = (await screen.findByText('Bare Ltd')).closest('tr') as HTMLElement;
    expect(within(row).getByText('No website')).toBeTruthy();
    expect(within(row).queryByRole('button', { name: 'Retry Crawl' })).toBeNull();
    expect(row.getAttribute('tabindex')).toBeNull();
  });

  it('keeps a failure the app has no words for to the tooltip, so rows stay short', async () => {
    const odd = lead(4, { company_name: 'Odd Shop', crawl_status: 'failed', crawl_error: 'something_new: details' });
    const { answer } = answers({ body: [odd], total: 1 });
    await renderInApp(RouterView, { path: `/campaigns/${CAMPAIGN_ID}/leads`, rest: answer });
    const row = (await screen.findByText('Odd Shop')).closest('tr') as HTMLElement;
    expect(within(row).getByText('Failed').closest('[title]')?.getAttribute('title')).toMatch(/^It failed for a reason the app cannot show/);
    expect(within(row).queryByText(/^It failed for a reason/)).toBeNull();
  });

  it('keeps the chosen group, stage and filter in the address and asks the board for them', async () => {
    const { answer, boardUrls } = answers();
    const { router } = await renderInApp(RouterView, { path: `/campaigns/${CAMPAIGN_ID}/leads`, rest: answer });
    await screen.findByText('Strong Shop');
    expect(boardUrls.at(-1)?.searchParams.get('limit')).toBe('100');
    expect(boardUrls.at(-1)?.searchParams.get('stage_key')).toBe('in.(strong)');
    await fireEvent.click(within(screen.getByRole('tablist', { name: 'Stages' })).getByRole('tab', { name: /Dead/ }));
    await expect.poll(() => router.currentRoute.value.query).toEqual({ stage: 'dead' });
    await expect.poll(() => boardUrls.at(-1)?.searchParams.get('stage_key')).toBe('in.(dead)');
    await fireEvent.update(screen.getByLabelText('Show'), 'crawl_failed');
    await expect.poll(() => router.currentRoute.value.query).toEqual({ stage: 'dead', show: 'crawl_failed' });
    await expect.poll(() => boardUrls.at(-1)?.searchParams.get('or')).toBe('(crawl_status.eq.failed,latest_jobs->crawl->>status.in.(failed,dead))');
    await fireEvent.click(within(screen.getByRole('tablist', { name: 'Lead groups' })).getByRole('tab', { name: /Closed/ }));
    await expect.poll(() => router.currentRoute.value.query).toEqual({ group: 'closed', show: 'crawl_failed' });
    await expect.poll(() => boardUrls.at(-1)?.searchParams.get('stage_key')).toBe('in.(disqualified)');
  });

  it('filters leads still crawling, and leads whose lookup failed', async () => {
    const { answer, boardUrls } = answers();
    await renderInApp(RouterView, { path: `/campaigns/${CAMPAIGN_ID}/leads?show=crawling`, rest: answer });
    await screen.findByText('Strong Shop');
    expect(boardUrls.at(-1)?.searchParams.get('latest_jobs->crawl->>status')).toBe('in.(queued,running)');
    const show = screen.getByLabelText('Show') as HTMLSelectElement;
    expect([...show.options].map((option) => option.textContent)).toEqual(['All leads', 'Crawling now', 'Never crawled', 'Crawl failed', 'No pages found', 'Registry failed']);
    await fireEvent.update(show, 'failed:enricher-1');
    await expect.poll(() => boardUrls.at(-1)?.searchParams.get('latest_enrichments->"enricher-1"->>status')).toBe('in.(failed,dead)');
  });

  it('shows a failed lookup with its reason and a retry', async () => {
    const failed = lead(3, { company_name: 'Unknown Ltd', latest_enrichments: { 'enricher-1': { name: 'Registry', kind: 'registry', status: 'failed', last_error: 'registry_result_empty: no record' } } });
    const { answer } = answers({ body: [failed], total: 1 });
    await renderInApp(RouterView, { path: `/campaigns/${CAMPAIGN_ID}/leads`, rest: answer });
    const row = (await screen.findByText('Unknown Ltd')).closest('tr') as HTMLElement;
    expect(within(row).getByText('The registry found no company for its tax or registration number.')).toBeTruthy();
    expect(within(row).getByRole('button', { name: 'Retry Registry' })).toBeTruthy();
  });

  it('keeps the sort of each group while switching groups', async () => {
    const { answer, boardUrls } = answers();
    await renderInApp(RouterView, { path: `/campaigns/${CAMPAIGN_ID}/leads`, rest: answer });
    await screen.findByText('Strong Shop');
    await fireEvent.click(screen.getByRole('button', { name: 'Domain' }));
    await expect.poll(() => boardUrls.at(-1)?.searchParams.get('order')).toMatch(/^domain\.asc/);
    const groups = screen.getByRole('tablist', { name: 'Lead groups' });
    await fireEvent.click(within(groups).getByRole('tab', { name: /Closed/ }));
    await expect.poll(() => boardUrls.at(-1)?.searchParams.get('order')).toMatch(/^updated_at\.desc/);
    await fireEvent.click(within(groups).getByRole('tab', { name: /To sort/ }));
    await expect.poll(() => screen.getByRole('columnheader', { name: 'Domain' }).getAttribute('aria-sort')).toBe('ascending');
  });

  it('opens on the first review stage with leads, ignores a stage that is not in the group, and keeps All when chosen', async () => {
    const { answer, boardUrls } = answers();
    const { router } = await renderInApp(RouterView, { path: `/campaigns/${CAMPAIGN_ID}/leads?stage=qualified`, rest: answer });
    await screen.findByText('Strong Shop');
    expect(boardUrls.at(-1)?.searchParams.get('stage_key')).toBe('in.(strong)');
    await fireEvent.click(within(screen.getByRole('tablist', { name: 'Stages' })).getByRole('tab', { name: /All/ }));
    await expect.poll(() => router.currentRoute.value.query).toEqual({ stage: 'all' });
    await expect.poll(() => boardUrls.at(-1)?.searchParams.get('stage_key')).toBe('in.(new,strong,needs_check,dead)');
  });

  it('comes back to the view last used for this campaign', async () => {
    sessionStorage.setItem(`crm.leads-view:${CAMPAIGN_ID}`, JSON.stringify({ stage: 'dead', show: 'crawl_failed' }));
    const { answer } = answers();
    const { router } = await renderInApp(RouterView, { path: `/campaigns/${CAMPAIGN_ID}/leads`, rest: answer });
    await expect.poll(() => router.currentRoute.value.query).toEqual({ stage: 'dead', show: 'crawl_failed' });
  });

  it('sends an empty campaign to Find', async () => {
    const { answer } = answers({ body: [], total: 0 }, {});
    await renderInApp(RouterView, { path: `/campaigns/${CAMPAIGN_ID}/leads`, rest: answer });
    expect(await screen.findByText('No leads in this campaign yet.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Find companies' }).getAttribute('href')).toBe(`/campaigns/${CAMPAIGN_ID}/find`);
  });
});

describe('leads address', () => {
  it('writes only what differs from the default and reads back the same view', () => {
    expect(leadsQuery({ group: 'to_sort', stage: null, show: 'all' })).toEqual({});
    const query = leadsQuery({ group: 'closed', stage: 'dead', show: 'crawl_failed' });
    expect(query).toEqual({ group: 'closed', stage: 'dead', show: 'crawl_failed' });
    expect(parseLeadsQuery(query)).toEqual({ group: 'closed', stage: 'dead', show: 'crawl_failed' });
    expect(parseLeadsQuery({ group: 'nope', stage: ['x'] })).toEqual({ group: 'to_sort', stage: null, show: 'all' });
  });
});

describe('waiting links', () => {
  it('sends "to review" to the first review stage with leads and "not sorted yet" to the start stage', () => {
    const counts = { new: 1, strong: 0, needs_check: 3 };
    const leads = (query?: Record<string, string>) => ({ name: 'campaign-leads', params: { campaignId: CAMPAIGN_ID }, ...(query ? { query } : {}) });
    expect(waitingTarget({ key: 'review', count: 3 }, CAMPAIGN_ID, STAGES, counts)).toEqual(leads({ stage: 'needs_check' }));
    expect(waitingTarget({ key: 'unsorted', count: 1 }, CAMPAIGN_ID, STAGES, counts)).toEqual(leads({ stage: 'new' }));
    expect(waitingTarget({ key: 'drafts', count: 1 }, CAMPAIGN_ID, STAGES, counts)).toBeNull();
  });
});
