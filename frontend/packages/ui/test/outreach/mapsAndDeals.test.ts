import { fireEvent, render, screen, waitFor, within } from '@testing-library/vue';
import { afterEach, describe, expect, it } from 'vitest';
import { DealBoard, MapsSearchForm } from '../../src';
import { mockCrm, type RpcHandler } from '../mockCrm';
import { findNotice, renderWithNotices } from './withNotices';
import { viewFailure, viewRoutes, withCrm, type ViewAnswer } from '../review/fixtures';

describe('MapsSearchForm', () => {
  afterEach(() => localStorage.clear());
  const job = { id: 'job-1', status: 'done', last_error: null, created_at: '2026-12-07T09:00:00Z', kind: 'enrich' };
  const board = [
    { id: 'e1', company_id: 'co-1', company_name: 'Known Bakery', domain: 'known.example', stage_label: 'New', crawl_status: 'done', created_at: '2026-12-07T09:01:00Z' },
    { id: 'e2', company_id: 'co-2', company_name: 'Fresh Bakery', domain: null, stage_label: 'New', crawl_status: null, created_at: '2026-12-07T09:01:00Z' },
    { id: 'e3', company_id: 'co-3', company_name: 'Old Bakery', domain: null, stage_label: 'New', crawl_status: null, created_at: '2026-12-07T09:01:00Z' },
  ];
  const details = [
    { id: 'co-1', created_at: '2026-01-01T00:00:00Z', enrollments: [{ campaign_id: 'camp-1', campaign_name: 'This' }, { campaign_id: 'camp-old', campaign_name: 'Spring list', stage_label: 'Contacted' }] },
    { id: 'co-2', created_at: '2026-12-07T09:01:00Z', enrollments: [{ campaign_id: 'camp-1', campaign_name: 'This' }] },
    { id: 'co-3', created_at: '2026-11-01T00:00:00Z', enrollments: [{ campaign_id: 'camp-1', campaign_name: 'This' }] },
  ];

  it('starts a search into the campaign, follows the job and marks known companies', async () => {
    const boardUrls: URL[] = [];
    const { crm, calls } = await mockCrm(
      'member',
      () => ({ status: 200, body: 'job-1' }),
      viewRoutes({
        jobs: [job],
        campaign_board: (url) => {
          boardUrls.push(url);
          return board;
        },
        company_detail: details,
      }),
    );
    const { emitted } = render(MapsSearchForm, { props: { campaignId: 'camp-1' }, ...withCrm(crm) });
    const search = screen.getByRole('button', { name: 'Search' }) as HTMLButtonElement;
    expect(search.disabled).toBe(true);
    await fireEvent.update(screen.getByLabelText('What to search for'), ' bakery ');
    await fireEvent.click(search);
    await waitFor(() => expect(calls).toEqual([{ name: 'maps_search', body: { p_query: 'bakery', p_location: '@48.0000000,10.0000000,4z', p_campaign_id: 'camp-1' } }]));
    await waitFor(() => expect(emitted('started')).toEqual([['job-1']]));
    expect(await screen.findByText('3 leads added, 2 already in the system (hidden).')).toBeTruthy();
    expect(screen.queryByText('Known Bakery')).toBeNull();
    expect(screen.queryByText('Old Bakery')).toBeNull();
    expect(screen.getByText('Fresh Bakery')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Show them' }));
    expect(screen.getByText('3 leads added, 2 already in the system.')).toBeTruthy();
    const known = screen.getByText('Known Bakery').closest('li') as HTMLElement;
    expect(within(known).getByText(/^Known: Spring list/)).toBeTruthy();
    const fresh = screen.getByText('Fresh Bakery').closest('li') as HTMLElement;
    expect(within(fresh).queryByText(/Known/)).toBeNull();
    const old = screen.getByText('Old Bakery').closest('li') as HTMLElement;
    expect(within(old).getByText('Known company')).toBeTruthy();
    expect(boardUrls[0]?.searchParams.get('source')).toBe('eq.maps search');
    expect(boardUrls[0]?.searchParams.get('created_at')).toBe('gte.2026-12-07T09:00:00Z');
  });

  it('shows a refused search and a failed job', async () => {
    const refused = await mockCrm('member', () => ({ status: 400, body: { code: '22023', message: 'maps_enricher_missing', details: '' } }));
    render(MapsSearchForm, { props: { campaignId: 'camp-1' }, ...withCrm(refused.crm) });
    await fireEvent.update(screen.getByLabelText('What to search for'), 'bakery');
    await fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect((await screen.findByRole('alert')).textContent).toBe('No Maps search is set up for this workspace.');
  });

  it('shows the job error when the search failed', async () => {
    const { crm } = await mockCrm('member', () => ({ status: 200, body: 'job-1' }), viewRoutes({ jobs: [{ ...job, status: 'failed', last_error: 'invalid_country' }] }));
    render(MapsSearchForm, { props: { campaignId: 'camp-1' }, ...withCrm(crm) });
    await fireEvent.update(screen.getByLabelText('What to search for'), 'bakery');
    await fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect((await screen.findByRole('alert')).textContent).toBe('The country is not a valid two-letter code.');
    expect(screen.getByText('Failed')).toBeTruthy();
  });

  it('searches around the remembered map area', async () => {
    localStorage.setItem('crm.maps-area', JSON.stringify({ lat: 46.253, lng: 20.1414, zoom: 12 }));
    const { crm, calls } = await mockCrm('member', () => ({ status: 200, body: 'job-1' }), viewRoutes({ jobs: [job] }));
    render(MapsSearchForm, { props: { campaignId: 'camp-1' }, ...withCrm(crm) });
    expect(screen.getByTestId('map-area').textContent?.trim()).toBe('46.25300, 20.14140 · zoom 12');
    await fireEvent.update(screen.getByLabelText('What to search for'), 'bakery');
    await fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(calls[0]?.body).toEqual({ p_query: 'bakery', p_location: '@46.2530000,20.1414000,12z', p_campaign_id: 'camp-1' }));
  });

  it('needs a campaign', async () => {
    const { crm } = await mockCrm('member');
    render(MapsSearchForm, { props: { campaignId: null }, ...withCrm(crm) });
    expect(screen.getByText('Choose a campaign first.')).toBeTruthy();
  });
});

describe('DealBoard', () => {
  const stages = [
    { id: 's1', key: 'proposal', label: 'Proposal', kind: 'open', position: 1 },
    { id: 's2', key: 'negotiation', label: 'Negotiation', kind: 'open', position: 2 },
    { id: 's3', key: 'won', label: 'Won', kind: 'won', position: 3 },
  ];
  const deals = [
    { id: 'd1', name: 'Redesign', company_id: 'co-1', company_name: 'Shop', stage_key: 'proposal', stage_label: 'Proposal', value: 1200, currency: 'EUR', expected_close: null, pipeline_id: 'p1' },
  ];

  async function setup(rpc?: RpcHandler, overrides: Record<string, ViewAnswer> = {}) {
    return mockCrm('member', rpc, viewRoutes({ stages, deal_board: deals, ...overrides }));
  }

  it('groups deals into open stage columns', async () => {
    const { crm } = await setup();
    render(DealBoard, { props: { pipelineId: 'p1', locale: 'en-US' }, ...withCrm(crm) });
    const proposal = await screen.findByRole('region', { name: 'Proposal' });
    expect(within(proposal).getByText('Redesign')).toBeTruthy();
    expect(within(proposal).getByText('Shop · €1,200')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Negotiation' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Won' })).toBeNull();
  });

  it('moves a deal to another stage, says so and can move it back', async () => {
    const { crm, calls } = await setup();
    renderWithNotices(DealBoard, { pipelineId: 'p1' }, crm);
    await fireEvent.update(await screen.findByLabelText('Move Redesign'), 'negotiation');
    await waitFor(() => expect(calls).toEqual([{ name: 'move_deal', body: { p_deal_id: 'd1', p_stage_key: 'negotiation' } }]));
    const notice = await findNotice('Redesign moved to Negotiation.');
    await fireEvent.click(notice.action('Undo'));
    await waitFor(() => expect(calls[1]).toEqual({ name: 'move_deal', body: { p_deal_id: 'd1', p_stage_key: 'proposal' } }));
    expect(await screen.findByText('Redesign moved back to Proposal.')).toBeTruthy();
  });

  it('shows the value total of every column in one currency format', async () => {
    const { crm } = await setup(undefined, {
      deal_board: [
        ...deals,
        { ...deals[0], id: 'd2', name: 'Shop audit', value: 300 },
        { ...deals[0], id: 'd3', name: 'Hosting', value: 50000, currency: 'HUF', stage_key: 'negotiation' },
        { ...deals[0], id: 'd4', name: 'No value yet', value: null, stage_key: 'negotiation' },
      ],
    });
    render(DealBoard, { props: { pipelineId: 'p1', locale: 'en-US' }, ...withCrm(crm) });
    const proposal = await screen.findByRole('region', { name: 'Proposal' });
    expect(within(proposal).getByRole('heading', { name: 'Proposal' }).nextElementSibling?.textContent).toBe('2 · €1,500');
    expect(within(proposal).getByText('Shop · €300')).toBeTruthy();
    const negotiation = screen.getByRole('region', { name: 'Negotiation' });
    expect(within(negotiation).getByRole('heading', { name: 'Negotiation' }).nextElementSibling?.textContent).toBe(`2 · ${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'HUF', maximumFractionDigits: 0 }).format(50000)}`);
  });

  it('offers Close as a proper button', async () => {
    const { crm } = await setup();
    render(DealBoard, { props: { pipelineId: 'p1' }, ...withCrm(crm) });
    expect((await screen.findByRole('button', { name: 'Close…' })).className).toContain('border');
  });

  it('shows a refused move', async () => {
    const { crm } = await setup(() => ({ status: 400, body: { code: '22023', message: 'use_close_deal', details: '' } }));
    render(DealBoard, { props: { pipelineId: 'p1' }, ...withCrm(crm) });
    await fireEvent.update(await screen.findByLabelText('Move Redesign'), 'negotiation');
    expect((await screen.findByRole('alert')).textContent).toBe('Use Close deal to mark a deal as won or lost.');
    expect((screen.getByLabelText('Move Redesign') as HTMLSelectElement).value).toBe('proposal');
  });

  it('closes a deal as lost with a reason', async () => {
    const { crm, calls } = await setup();
    renderWithNotices(DealBoard, { pipelineId: 'p1', lostReasons: ['budget', 'timing'] }, crm);
    await fireEvent.click(await screen.findByRole('button', { name: 'Close…' }));
    const submit = await screen.findByRole('button', { name: 'Close deal' });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    await fireEvent.click(screen.getByLabelText('Lost'));
    await fireEvent.update(screen.getByLabelText('Lost reason'), 'budget');
    await fireEvent.click(submit);
    await waitFor(() => expect(calls).toEqual([{ name: 'close_deal', body: { p_deal_id: 'd1', p_won: false, p_reason: 'budget' } }]));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Close deal' })).toBeNull());
    expect(await screen.findByText('Redesign closed as lost.')).toBeTruthy();
  });

  it('closes a deal as won without a reason', async () => {
    const { crm, calls } = await setup();
    render(DealBoard, { props: { pipelineId: 'p1' }, ...withCrm(crm) });
    await fireEvent.click(await screen.findByRole('button', { name: 'Close…' }));
    await fireEvent.click(await screen.findByLabelText('Won'));
    await fireEvent.click(screen.getByRole('button', { name: 'Close deal' }));
    await waitFor(() => expect(calls).toEqual([{ name: 'close_deal', body: { p_deal_id: 'd1', p_won: true } }]));
  });

  it('shows empty and error states', async () => {
    const empty = await setup(undefined, { deal_board: [] });
    render(DealBoard, { props: { pipelineId: 'p1' }, ...withCrm(empty.crm) });
    expect(await screen.findByText('No open deals.')).toBeTruthy();

    const failing = await setup(undefined, { deal_board: viewFailure() });
    render(DealBoard, { props: { pipelineId: 'p1' }, ...withCrm(failing.crm) });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('says when the board shows only the first deals of a larger pipeline', async () => {
    const { crm } = await mockCrm('member', undefined, ({ name }) =>
      name === 'stages' ? { body: stages } : name === 'deal_board' ? { body: deals, total: 1500 } : undefined,
    );
    render(DealBoard, { props: { pipelineId: 'p1' }, ...withCrm(crm) });
    expect((await screen.findByText(/Showing the first/)).textContent?.replace(/\s+/g, ' ').trim()).toBe(`Showing the first 1 of ${(1500).toLocaleString()} open deals.`);
  });
});
