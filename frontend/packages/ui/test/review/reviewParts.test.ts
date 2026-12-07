import { fireEvent, render, screen, waitFor, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { useUnsavedGuard } from '@crm/vue';
import { ContactPicker, DecisionCard, EnricherRunButton, ScreenshotPane, UnsavedChangesDialog } from '../../src';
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

const linkProfile = {
  id: 'sp0',
  config: { page_classification: { rules: [{ pattern: '/contact', type: 'contact' }, { pattern: '/imprint', type: 'imprint' }] } },
};

const views = (overrides: Record<string, ViewAnswer> = {}) =>
  viewRoutes(
    { company_detail: [company], crawl_runs: [crawlRun], field_definitions: definitions, facts, jobs: [], scrape_profiles: [linkProfile], ...overrides },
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

  it('keeps the screenshots of the last done crawl and says when a newer recrawl failed', async () => {
    const failed = { ...crawlRun, id: 'run-2', status: 'failed', error: 'run_crashed: timeout', screenshots: [], extracts: {}, created_at: '2026-12-05T00:00:00Z' };
    const { crm } = await setup(undefined, { crawl_runs: (url) => (url.searchParams.get('status') === 'eq.done' ? [crawlRun] : [failed]) });
    render(ScreenshotPane, { props: { companyId: 'co-1' }, ...withCrm(crm) });
    expect(await screen.findByAltText('Screenshot of the home page')).toBeTruthy();
    expect((await screen.findByText(/^Last recrawl failed: It failed for a reason the app cannot show/)).getAttribute('role')).toBe('status');
    expect(screen.queryByText(/run_crashed/)).toBeNull();
  });

  it('says when the only crawl failed', async () => {
    const failed = { ...crawlRun, status: 'failed', error: 'blocked_by_signal: parked', screenshots: [] };
    const { crm } = await setup(undefined, { crawl_runs: (url) => (url.searchParams.get('status') === 'eq.done' ? [] : [failed]) });
    render(ScreenshotPane, { props: { companyId: 'co-1' }, ...withCrm(crm) });
    expect(await screen.findByText('Last crawl failed: A signal marked this website as blocked.')).toBeTruthy();
    expect(screen.getByText('No screenshot from this crawl.')).toBeTruthy();
  });

  it('takes quick-link rules from the default scrape profile, and props override them', async () => {
    const localized = { ...crawlRun, extracts: { contacts: [{ email: 'a@shop.example', page_url: 'https://shop.example/kapcsolat' }, { email: 'b@shop.example', page_url: 'https://shop.example/contact' }] } };
    const profile = { id: 'sp1', config: { page_classification: { rules: [{ pattern: '/(kapcsolat)', type: 'contact' }, { pattern: '([', type: 'terms' }] } } };
    const { crm } = await setup(undefined, { crawl_runs: [localized], scrape_profiles: [profile] });
    render(ScreenshotPane, { props: { companyId: 'co-1' }, ...withCrm(crm) });
    await waitFor(() => expect(screen.getByRole('link', { name: 'Contact' }).getAttribute('href')).toBe('https://shop.example/kapcsolat'));

    const other = await setup(undefined, { crawl_runs: [localized], scrape_profiles: [profile] });
    render(ScreenshotPane, { props: { companyId: 'co-1', linkRules: [{ type: 'Reach us', pattern: /contact/ }] }, ...withCrm(other.crm) });
    expect((await screen.findByRole('link', { name: 'Reach us' })).getAttribute('href')).toBe('https://shop.example/contact');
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

  it('keeps the card compact: the source is a chip next to the label with value and time in its tooltip, and no value line repeats the input', async () => {
    const { crm } = await setup();
    render(DecisionCard, { props: { companyId: 'co-1', fieldKeys: ['brand_name', 'revenue'] }, ...withCrm(crm) });
    const brand = (await screen.findByLabelText('Brand name')) as HTMLInputElement;
    const labelRow = screen.getByText('Brand name', { selector: 'label' }).parentElement as HTMLElement;
    const chip = within(labelRow).getByText('AI');
    expect(chip.closest('[data-source-chip]')?.getAttribute('title')).toMatch(/^Shopy · .+2026/);
    expect(screen.queryByText('Shopy')).toBeNull();
    expect(brand.value).toBe('Shopy');
    expect(screen.queryByText('1,200')).toBeNull();
    expect(screen.queryByText('—')).toBeNull();
  });

  it('puts grouped fields in one row', async () => {
    const { crm } = await setup();
    render(DecisionCard, { props: { companyId: 'co-1', fieldKeys: [['brand_name', 'revenue'], 'legal_name'] }, ...withCrm(crm) });
    const brand = await screen.findByLabelText('Brand name');
    const row = brand.closest('[data-field]')?.parentElement as HTMLElement;
    expect(within(row).getByLabelText('Revenue')).toBeTruthy();
    expect(within(row).queryByLabelText('Legal name')).toBeNull();
  });

  it('offers a configured fallback value in one click and marks the field as edited', async () => {
    const { crm } = await setup();
    const { emitted } = render(DecisionCard, { props: { companyId: 'co-1', fieldKeys: ['brand_name'], fallbacks: { brand_name: 'webshop csapat' } }, ...withCrm(crm) });
    const brand = (await screen.findByLabelText('Brand name')) as HTMLInputElement;
    expect(screen.queryByRole('button', { name: /^Use / })).toBeNull();
    await fireEvent.update(brand, '');
    await fireEvent.click(await screen.findByRole('button', { name: 'Use “webshop csapat”' }));
    expect(brand.value).toBe('webshop csapat');
    expect(brand.closest('[data-field]')?.hasAttribute('data-edited')).toBe(true);
    expect(screen.queryByRole('button', { name: /^Use / })).toBeNull();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false);
    await waitFor(() => expect(emitted('dirty')).toEqual([[true]]));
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

describe('DecisionCard edits', () => {
  it('keeps unsaved edits when the same company is read again, and takes the new values of untouched fields', async () => {
    let current = { ...company };
    const { crm } = await setup(undefined, { company_detail: () => [current] });
    render(DecisionCard, { props: { companyId: 'co-1', fieldKeys: ['brand_name', 'revenue'] }, ...withCrm(crm) });
    await fireEvent.update(await screen.findByLabelText('Brand name'), 'Typed brand');
    current = { ...company, attributes: { brand_name: 'Server brand', revenue: 9999 }, updated_at: '2026-12-02T00:00:00Z' };
    await crm.queryClient.invalidateQueries();
    await waitFor(() => expect((screen.getByLabelText('Revenue') as HTMLInputElement).value).toBe('9999'));
    expect((screen.getByLabelText('Brand name') as HTMLInputElement).value).toBe('Typed brand');
  });

  function guardedHost(fieldKeys: string[] = ['brand_name']) {
    const moved = ref(0);
    const Host = defineComponent({
      setup() {
        const card = ref<InstanceType<typeof DecisionCard> | null>(null);
        const unsaved = useUnsavedGuard({
          hasChanges: () => card.value?.isDirty ?? false,
          save: () => card.value?.submit() ?? Promise.resolve(true),
          discard: () => card.value?.reset(),
        });
        return () => [
          h(DecisionCard, { ref: card, companyId: 'co-1', fieldKeys }),
          h('button', { onClick: () => unsaved.guard(() => (moved.value += 1)) }, 'Next lead'),
          h(UnsavedChangesDialog, {
            open: unsaved.open.value,
            saving: unsaved.saving.value,
            fields: card.value?.changedLabels ?? [],
            onSave: () => unsaved.saveAndContinue(),
            onDiscard: () => unsaved.discardAndContinue(),
            onCancel: () => unsaved.cancel(),
          }),
        ];
      },
    });
    return { Host, moved };
  }

  it('moves on at once without edits', async () => {
    const { crm } = await setup();
    const { Host, moved } = guardedHost();
    render(Host, withCrm(crm));
    await screen.findByLabelText('Brand name');
    await fireEvent.click(screen.getByRole('button', { name: 'Next lead' }));
    expect(moved.value).toBe(1);
    expect(screen.queryByText('Save changes first?')).toBeNull();
  });

  it('asks before leaving edits: cancel stays, save saves then moves, discard drops them', async () => {
    const { crm, calls } = await setup(() => ({ status: 200, body: {} }));
    const { Host, moved } = guardedHost();
    render(Host, withCrm(crm));
    await fireEvent.update(await screen.findByLabelText('Brand name'), 'Edited');
    await fireEvent.click(screen.getByRole('button', { name: 'Next lead' }));
    expect(await screen.findByText('Save changes first?')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Edited fields' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Brand name']);
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Save changes first?')).toBeNull());
    expect(moved.value).toBe(0);

    await fireEvent.click(screen.getByRole('button', { name: 'Next lead' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Save and continue' }));
    await waitFor(() => expect(moved.value).toBe(1));
    expect(calls).toEqual([{ name: 'set_fields', body: { p_entity: 'company', p_id: 'co-1', p_values: { brand_name: 'Edited' } } }]);
  });

  it('asks before leaving typed text that is not a valid value yet, and clears it on discard', async () => {
    const { crm, calls } = await setup();
    const { Host, moved } = guardedHost(['revenue']);
    render(Host, withCrm(crm));
    const revenue = (await screen.findByLabelText('Revenue')) as HTMLInputElement;
    const original = revenue.value;
    await fireEvent.update(revenue, 'lots');
    await fireEvent.click(screen.getByRole('button', { name: 'Next lead' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Save and continue' }));
    expect(moved.value).toBe(0);
    await fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(moved.value).toBe(1));
    expect((screen.getByLabelText('Revenue') as HTMLInputElement).value).toBe(original);
    expect(screen.queryByText('Enter a number.')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('discards the edits and moves on', async () => {
    const { crm, calls } = await setup();
    const { Host, moved } = guardedHost();
    render(Host, withCrm(crm));
    await fireEvent.update(await screen.findByLabelText('Brand name'), 'Edited');
    await fireEvent.click(screen.getByRole('button', { name: 'Next lead' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(moved.value).toBe(1));
    expect((screen.getByLabelText('Brand name') as HTMLInputElement).value).toBe('Shopy');
    expect(calls).toEqual([]);
  });

  it('stays when saving fails', async () => {
    const { crm } = await setup(() => ({ status: 400, body: { code: '22023', message: 'invalid_field_value', details: '' } }));
    const { Host, moved } = guardedHost();
    render(Host, withCrm(crm));
    await fireEvent.update(await screen.findByLabelText('Brand name'), 'Edited');
    await fireEvent.click(screen.getByRole('button', { name: 'Next lead' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Save and continue' }));
    expect(await screen.findByText('This value does not fit the field.')).toBeTruthy();
    expect(moved.value).toBe(0);
  });
});
