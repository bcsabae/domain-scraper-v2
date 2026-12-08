import { fireEvent, screen, waitFor, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import PasteDomains from '../src/campaigns/find/PasteDomains.vue';
import { parseDomainList } from '../src/campaigns/find/domainList';
import { checkDomains } from '../src/campaigns/find/usePasteDomains';
import { PASTED_SOURCE } from '@crm/vue';
import { NoticeHost } from '@crm/ui';
import { defineComponent, h } from 'vue';
import type { Answer, ApiCall } from '../../packages/ui/test/mockCrm';
import { renderInApp } from './renderInApp';

describe('domain list', () => {
  it('reads one entry per line or comma, merges duplicates and keeps each rejected line whole', () => {
    expect(parseDomainList('a.hu\nhttps://www.a.hu, b.hu; not a domain at all\nlocalhost\n10.0.0.1')).toEqual({
      domains: ['a.hu', 'b.hu'],
      invalid: ['not a domain at all', 'localhost', '10.0.0.1'],
      duplicates: 1,
    });
  });

  it('marks each domain new, known from another campaign, or already in this one', () => {
    const companies = [
      { id: 'c1', domain: 'known.hu' },
      { id: 'c2', domain: 'here.hu' },
    ];
    const enrollments = new Map([
      ['c1', [{ campaignId: 'other', campaignName: 'Other', stageLabel: 'Contacted' }]],
      ['c2', [{ campaignId: 'this', campaignName: 'This', stageLabel: 'New' }]],
    ]);
    expect(checkDomains(['new.hu', 'known.hu', 'here.hu'], companies, enrollments, 'this').map((d) => [d.domain, d.status, d.otherCampaigns.length])).toEqual([
      ['new.hu', 'new', 0],
      ['known.hu', 'known', 1],
      ['here.hu', 'in_campaign', 0],
    ]);
  });
});

const rest = (call: ApiCall): Answer | undefined => {
  if (call.name === 'companies') return { body: [{ id: 'c1', domain: 'known.hu', name: 'Known' }] };
  if (call.name === 'company_detail') return { body: [{ id: 'c1', enrollments: [{ campaign_id: 'camp-2', campaign_name: 'Garden', stage_label: 'Contacted' }] }] };
  return undefined;
};

const rpc = (call: ApiCall): Answer | undefined => {
  if (call.name === 'upsert_company' && JSON.stringify(call.body).includes('broken.hu')) return { status: 400, body: { code: '22023', message: 'invalid_domain', details: '', hint: null } };
  if (call.name === 'upsert_company') return { status: 200, body: 'c-new' };
  if (call.name === 'enroll') return { status: 200, body: (call.body.p_company_ids as string[]).map((id) => `e-${id}`) };
  return undefined;
};

describe('paste domains box', () => {
  it('checks the list first, then creates only new companies and enrolls them with the known ones', async () => {
    const { calls } = await renderInApp(PasteDomains, { path: '/campaigns/camp-1/find', props: { campaignId: 'camp-1' }, rest, rpc });
    await fireEvent.update(screen.getByLabelText('Domains'), 'https://www.new.hu/\nknown.hu\nnonsense');
    await fireEvent.click(screen.getByRole('button', { name: 'Check domains' }));
    const list = await screen.findByRole('list', { name: 'Checked domains' });
    await waitFor(() => expect(within(list).getByText(/Known: Garden · Contacted/)).toBeTruthy());
    expect(within(list).getByText('Not known')).toBeTruthy();
    expect(screen.getByText('1 not known · 1 known from other campaigns')).toBeTruthy();
    expect(within(list).getAllByRole('listitem')[0]?.textContent).toContain('known.hu');
    expect(screen.getByText('Left out, not a domain: “nonsense”')).toBeTruthy();
    expect(calls).toEqual([]);
    await fireEvent.click(screen.getByRole('button', { name: 'Add 2 to campaign' }));
    await waitFor(() => expect(calls.map((c) => c.name)).toEqual(['upsert_company', 'enroll']));
    expect(calls[1]?.body).toEqual({ p_campaign_id: 'camp-1', p_company_ids: ['c-new', 'c1'], p_source: PASTED_SOURCE });
    expect(await screen.findByRole('button', { name: 'Check domains' })).toBeTruthy();
  });

  it('adds the rest and names the domain the server refused, with its reason', async () => {
    const Page = defineComponent({ setup: () => () => [h(PasteDomains, { campaignId: 'camp-1' }), h(NoticeHost)] });
    const { calls } = await renderInApp(Page, { path: '/campaigns/camp-1/find', rest, rpc });
    await fireEvent.update(screen.getByLabelText('Domains'), 'new.hu\nbroken.hu');
    await fireEvent.click(screen.getByRole('button', { name: 'Check domains' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Add 2 to campaign' }));
    await waitFor(() => expect(calls.map((c) => c.name)).toEqual(['upsert_company', 'upsert_company', 'enroll']));
    expect(calls[2]?.body).toMatchObject({ p_company_ids: ['c-new'] });
    expect((await screen.findAllByText(/1 added;.*Could not be added: broken\.hu \(/)).length).toBeGreaterThan(0);
  });

  it('can leave out companies already worked in other campaigns', async () => {
    const { calls } = await renderInApp(PasteDomains, { path: '/campaigns/camp-1/find', props: { campaignId: 'camp-1' }, rest, rpc });
    await fireEvent.update(screen.getByLabelText('Domains'), 'new.hu\nknown.hu');
    await fireEvent.click(screen.getByRole('button', { name: 'Check domains' }));
    await fireEvent.click(await screen.findByLabelText('Leave out the 1 known from other campaigns'));
    await fireEvent.click(screen.getByRole('button', { name: 'Add 1 to campaign' }));
    await waitFor(() => expect(calls.map((c) => c.name)).toEqual(['upsert_company', 'enroll']));
    expect(calls[1]?.body).toMatchObject({ p_company_ids: ['c-new'] });
    expect(await screen.findByText(/Last paste: 1 added/)).toBeTruthy();
  });

  it('keeps the list and shows why when enrolling fails', async () => {
    await renderInApp(PasteDomains, {
      path: '/campaigns/camp-1/find',
      props: { campaignId: 'camp-1' },
      rest,
      rpc: (call) => (call.name === 'enroll' ? { status: 400, body: { code: '22023', message: 'campaign_closed', details: '', hint: null } } : rpc(call)),
    });
    await fireEvent.update(screen.getByLabelText('Domains'), 'known.hu');
    await fireEvent.click(screen.getByRole('button', { name: 'Check domains' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Add 1 to campaign' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Checked domains' })).toBeTruthy();
  });

  it('does not offer to add when the known-company check failed', async () => {
    await renderInApp(PasteDomains, {
      path: '/campaigns/camp-1/find',
      props: { campaignId: 'camp-1' },
      rest: (call) => (call.name === 'companies' ? { status: 500, body: { message: 'boom' } } : undefined),
      rpc,
    });
    await fireEvent.update(screen.getByLabelText('Domains'), 'new.hu');
    await fireEvent.click(screen.getByRole('button', { name: 'Check domains' }));
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    expect((screen.getByRole('button', { name: /to campaign$/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('adds nothing when every domain is already in the campaign', async () => {
    await renderInApp(PasteDomains, {
      path: '/campaigns/camp-2/find',
      props: { campaignId: 'camp-2' },
      rest,
      rpc,
    });
    await fireEvent.update(screen.getByLabelText('Domains'), 'known.hu');
    await fireEvent.click(screen.getByRole('button', { name: 'Check domains' }));
    expect(await screen.findByText('Already in this campaign')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Add 0 to campaign' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
