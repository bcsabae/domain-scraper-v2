import { fireEvent, screen, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import CampaignsPage from '../src/campaigns/CampaignsPage.vue';
import type { Answer, ApiCall } from '../../packages/ui/test/mockCrm';
import { CAMPAIGN_ID, campaign, STAGE_ROWS } from '../../packages/ui/test/leads/fixtures';
import { renderInApp } from './renderInApp';

const renderPage = (rest: (call: ApiCall) => Answer | undefined) => renderInApp(CampaignsPage, { path: '/campaigns', rest });

const answers =
  (inbox: Answer) =>
  (call: ApiCall): Answer | undefined => {
    if (call.name === 'campaigns') return { body: [campaign()] };
    if (call.name === 'stages') return { body: STAGE_ROWS };
    if (call.name === 'sequence_steps') return { body: [] };
    if (call.name === 'inbox') return inbox;
    return undefined;
  };

async function campaignRow(): Promise<HTMLElement> {
  const row = (await screen.findByText('Test campaign')).closest('tr');
  expect(row).not.toBeNull();
  return row as HTMLElement;
}

describe('campaigns page', () => {
  it('shows each campaign with its funnel and what is waiting', async () => {
    await renderPage(answers({ body: [], total: 0 }));
    const row = await campaignRow();
    expect(await within(row).findByText('2 strong')).toBeTruthy();
    expect(within(row).getByText('1 not sorted yet')).toBeTruthy();
    expect(within(row).getByText('1 not sorted yet').closest('a')?.getAttribute('href')).toBe(`/campaigns/${CAMPAIGN_ID}/leads?stage=new`);
    expect(within(row).getByText('2 strong').closest('a')?.getAttribute('href')).toBe(`/campaigns/${CAMPAIGN_ID}/leads?stage=strong`);
    const cells = within(row).getAllByRole('cell').map((cell) => cell.textContent?.trim());
    expect(cells.slice(2, 7)).toEqual(['3', '2', '4', '0', '0']);
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent?.trim())).toEqual([
      'Campaign',
      'Waiting for you',
      'Found',
      'Crawled',
      'Qualified',
      'Contacted',
      'Replied',
    ]);
  });

  it('shows the error in the row when the message counts cannot be read', async () => {
    await renderPage(answers({ status: 500, body: { message: 'boom' } }));
    const row = await campaignRow();
    expect(await within(row).findByRole('alert')).toBeTruthy();
    expect(within(row).queryByText('Nothing waiting')).toBeNull();
  });

  it('marks a paused campaign', async () => {
    await renderPage((call) => {
      if (call.name === 'campaigns') return { body: [{ ...campaign(), status: 'paused' }] };
      return answers({ body: [], total: 0 })(call);
    });
    const row = await campaignRow();
    expect(within(row).getByText('Paused')).toBeTruthy();
  });

  it('opens a campaign from its row', async () => {
    const { router } = await renderPage(answers({ body: [], total: 0 }));
    const row = await campaignRow();
    await fireEvent.click(within(row).getAllByRole('cell')[3] as HTMLElement);
    await expect.poll(() => router.currentRoute.value.fullPath).toBe(`/campaigns/${CAMPAIGN_ID}/leads`);
  });

  it('offers a new campaign when there is none yet', async () => {
    await renderPage((call) => (call.name === 'campaigns' ? { body: [] } : undefined));
    expect(await screen.findByText(/No campaigns yet/)).toBeTruthy();
    const links = screen.getAllByRole('link', { name: 'New campaign' });
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/campaigns/new', '/campaigns/new']);
  });

  it('shows the error with a retry when the list cannot be read', async () => {
    await renderPage((call) => (call.name === 'campaigns' ? { status: 500, body: { message: 'boom' } } : undefined));
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
