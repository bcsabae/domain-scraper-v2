import { fireEvent, render, screen, waitFor } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { ContactPicker, DecisionCard, EnricherRunButton, ScreenshotPane } from '../../src';
import { mockCrm, type RpcHandler } from '../mockCrm';
import { viewFailure, viewRoutes, withCrm, type ViewAnswer } from './fixtures';

const company = {
  id: 'co-1',
  name: 'Shop',
  legal_name: 'Shop Ltd',
  tax_no: null,
  attributes: { brand_name: 'Shopy', revenue: 1200 },
  presences: [{ id: 'p1', kind: 'domain', identifier: 'shop.example', url: 'https://shop.example' }],
  contacts: [],
  primary_contact_id: null,
  updated_at: '2026-12-01T00:00:00Z',
};

const crawlRun = {
  id: 'run-1',
  status: 'done',
  error: null,
  identifier: 'shop.example',
  extracts: {
    contacts: [
      { email: 'anna@shop.example', page_url: 'https://shop.example/contact' },
      { email: 'clerk@bank.example', page_url: 'https://shop.example/terms' },
    ],
    generic_contacts: [{ email: 'info@shop.example', page_url: 'https://shop.example/imprint' }],
  },
  screenshots: [
    { url: 'https://shop.example/', kind: 'home', path: 'ws/job/home.jpg', w: 1280, h: 800 },
    { url: 'https://shop.example/p/1', kind: 'product', path: 'ws/job/product.jpg', w: 1280, h: 800 },
  ],
  finished_at: '2026-12-01T00:00:00Z',
  created_at: '2026-12-01T00:00:00Z',
};

const definitions = [
  { id: 'f1', key: 'brand_name', label: 'Brand name', type: 'text', options: {}, entity: 'company', campaign_id: null },
  { id: 'f2', key: 'revenue', label: 'Revenue', type: 'number', options: {}, entity: 'company', campaign_id: null },
];

const facts = [
  { id: 'fa1', field_key: 'brand_name', value: 'Shopy', source: 'ai', source_url: null, observed_at: '2026-12-01T00:00:00Z', priority: 2 },
  { id: 'fa2', field_key: 'legal_name', value: 'Shop Ltd', source: 'registry', source_url: 'https://registry.example/1', observed_at: '2026-12-01T00:00:00Z', priority: 3 },
];

const views = (overrides: Record<string, ViewAnswer> = {}) =>
  viewRoutes(
    { company_detail: [company], crawl_runs: [crawlRun], field_definitions: definitions, facts, jobs: [], ...overrides },
    { 'ws/job/home.jpg': '/object/sign/crawls/ws/job/home.jpg?token=t1', 'ws/job/product.jpg': '/object/sign/crawls/ws/job/product.jpg?token=t2' },
  );

async function setup(rpc?: RpcHandler, overrides?: Record<string, ViewAnswer>) {
  return mockCrm('member', rpc, views(overrides));
}

describe('ScreenshotPane', () => {
  it('shows the signed screenshot, the site link and quick links', async () => {
    const { crm } = await setup();
    render(ScreenshotPane, { props: { companyId: 'co-1' }, ...withCrm(crm) });
    const image = (await screen.findByAltText('Screenshot of the home page')) as HTMLImageElement;
    expect(image.src).toBe('http://api.test/storage/v1/object/sign/crawls/ws/job/home.jpg?token=t1');
    const site = screen.getByRole('link', { name: /Open site/ });
    expect(site.getAttribute('href')).toBe('https://shop.example');
    expect(site.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByRole('link', { name: 'Contact' }).getAttribute('href')).toBe('https://shop.example/contact');
    expect(screen.getByRole('link', { name: 'Imprint' }).getAttribute('href')).toBe('https://shop.example/imprint');
    await fireEvent.click(screen.getByRole('tab', { name: 'product' }));
    expect(((await screen.findByAltText('Screenshot of the product page')) as HTMLImageElement).src).toContain('token=t2');
  });

  it('says when the site was never crawled', async () => {
    const { crm } = await setup(undefined, { crawl_runs: [] });
    render(ScreenshotPane, { props: { companyId: 'co-1' }, ...withCrm(crm) });
    expect(await screen.findByText('The website has not been crawled yet.')).toBeTruthy();
  });

  it('shows a read error with retry', async () => {
    const { crm } = await setup(undefined, { crawl_runs: viewFailure() });
    render(ScreenshotPane, { props: { companyId: 'co-1' }, ...withCrm(crm) });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('shows the loading state first', async () => {
    const { crm } = await setup();
    render(ScreenshotPane, { props: { companyId: 'co-1' }, ...withCrm(crm) });
    expect(screen.getByRole('status').textContent).toContain('Loading');
  });
});

describe('DecisionCard', () => {
  it('shows the chosen fields with their sources and saves only changed values', async () => {
    const { crm, calls } = await setup(() => ({ status: 200, body: {} }));
    const { emitted } = render(DecisionCard, { props: { companyId: 'co-1', fieldKeys: ['brand_name', 'legal_name', 'revenue', 'unknown_key'] }, ...withCrm(crm) });
    const brand = (await screen.findByLabelText('Brand name')) as HTMLInputElement;
    expect(brand.value).toBe('Shopy');
    expect(screen.getByText('AI')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Registry' }).getAttribute('href')).toBe('https://registry.example/1');
    expect(screen.queryByText('unknown_key')).toBeNull();
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await fireEvent.update(brand, 'Shop Brand');
    await fireEvent.update(screen.getByLabelText('Revenue'), '2500');
    await fireEvent.click(save);
    await waitFor(() =>
      expect(calls).toEqual([{ name: 'set_fields', body: { p_entity: 'company', p_id: 'co-1', p_values: { brand_name: 'Shop Brand', revenue: 2500 } } }]),
    );
    await waitFor(() => expect(emitted('saved')).toEqual([[['brand_name', 'revenue']]]));
  });

  it('blocks saving while a value is invalid', async () => {
    const { crm } = await setup();
    render(DecisionCard, { props: { companyId: 'co-1', fieldKeys: ['revenue'] }, ...withCrm(crm) });
    await fireEvent.update(await screen.findByLabelText('Revenue'), 'lots');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows the save error', async () => {
    const { crm } = await setup(() => ({ status: 400, body: { code: '22023', message: 'invalid_field_value', details: '' } }));
    render(DecisionCard, { props: { companyId: 'co-1', fieldKeys: ['brand_name'] }, ...withCrm(crm) });
    await fireEvent.update(await screen.findByLabelText('Brand name'), 'X');
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toBe('This value does not fit the field.');
  });

  it('says when the company is missing', async () => {
    const { crm } = await setup(undefined, { company_detail: [] });
    render(DecisionCard, { props: { companyId: 'co-1', fieldKeys: ['brand_name'] }, ...withCrm(crm) });
    expect(await screen.findByText('This company was not found.')).toBeTruthy();
  });

  it('re-runs the registry and tells when nothing was queued', async () => {
    const { crm, calls } = await setup(() => ({ status: 200, body: 0 }));
    render(DecisionCard, { props: { companyId: 'co-1', fieldKeys: ['brand_name'], enricherId: 'enr-1' }, ...withCrm(crm) });
    await fireEvent.click(await screen.findByRole('button', { name: 'Re-run registry' }));
    await waitFor(() => expect(calls).toEqual([{ name: 'run_enricher', body: { p_enricher_id: 'enr-1', p_company_ids: ['co-1'] } }]));
    expect((await screen.findByText(/Nothing was queued/)).getAttribute('role')).toBe('status');
  });
});

describe('EnricherRunButton', () => {
  it('shows the status of the latest job', async () => {
    const { crm } = await setup(undefined, { jobs: [{ id: 'job-1', status: 'failed', last_error: 'registry_down', updated_at: '2026-12-01T00:00:00Z' }] });
    render(EnricherRunButton, { props: { enricherId: 'enr-1', companyId: 'co-1', label: 'Re-run' }, ...withCrm(crm) });
    expect(await screen.findByText('Failed')).toBeTruthy();
  });
});

describe('ContactPicker', () => {
  it('orders own-domain people first, hides noise behind show all, and picks a crawl contact', async () => {
    const { crm, calls } = await setup(() => ({ status: 200, body: 'contact-9' }));
    const { emitted } = render(ContactPicker, { props: { companyId: 'co-1', noiseDomains: ['bank.example'] }, ...withCrm(crm) });
    await screen.findByText('anna@shop.example');
    const items = () => screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(items().map((t) => t.match(/^\s*(\S+@[a-z.]+\.example)/)?.[1])).toEqual(['anna@shop.example', 'info@shop.example']);
    expect(screen.getAllByRole('listitem')[0]?.dataset.personal).toBe('true');
    expect(screen.queryByText('clerk@bank.example')).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: 'Show all (1 hidden)' }));
    expect(screen.getByText('clerk@bank.example')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Pick anna@shop.example' }));
    await waitFor(() =>
      expect(calls).toEqual([
        { name: 'pick_contact', body: { p_company_id: 'co-1', p_email: 'anna@shop.example', p_source_url: 'https://shop.example/contact' } },
      ]),
    );
    await waitFor(() => expect(emitted('picked')).toEqual([['contact-9']]));
  });

  it('makes an existing contact primary instead of picking it again', async () => {
    const existing = { ...company, contacts: [{ id: 'c1', kind: 'generic', email: 'info@shop.example', archived_at: null }] };
    const { crm, calls } = await setup(() => ({ status: 204, body: undefined }), { company_detail: [existing] });
    render(ContactPicker, { props: { companyId: 'co-1' }, ...withCrm(crm) });
    await fireEvent.click(await screen.findByRole('button', { name: 'Pick info@shop.example' }));
    await waitFor(() => expect(calls).toEqual([{ name: 'set_primary_contact', body: { p_company_id: 'co-1', p_contact_id: 'c1' } }]));
  });

  it('shows the empty state and the pick error', async () => {
    const { crm } = await setup(undefined, { crawl_runs: [] });
    render(ContactPicker, { props: { companyId: 'co-1' }, ...withCrm(crm) });
    expect(await screen.findByText('No email or phone found yet.')).toBeTruthy();

    const failing = await setup(() => ({ status: 400, body: { code: '22023', message: 'contact_belongs_to_other_company', details: '' } }));
    render(ContactPicker, { props: { companyId: 'co-1' }, ...withCrm(failing.crm) });
    await fireEvent.click(await screen.findByRole('button', { name: 'Pick anna@shop.example' }));
    expect((await screen.findByRole('alert')).textContent).toBe('This contact belongs to another company.');
  });
});
