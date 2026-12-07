import { fireEvent, render, screen, waitFor, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { CompanyData, CompanyTimeline, ContactList } from '../../src';
import { mockCrm, type RpcHandler } from '../mockCrm';
import { viewFailure, viewRoutes, withCrm, type ViewAnswer } from '../review/fixtures';

describe('CompanyTimeline', () => {
  const entries = [
    { id: 't3', type: 'fields.changed', payload: { entity: 'company', source: 'manual', changes: { brand_name: {} } }, actor_kind: 'user', actor_user_id: 'gone', created_at: '2026-12-03T10:00:00Z', company_id: 'co-1', enrollment_id: null, deal_id: null },
    { id: 't2', type: 'note', payload: { text: 'Called, call back later' }, actor_kind: 'user', actor_user_id: 'u1', created_at: '2026-12-02T10:00:00Z', company_id: 'co-1', enrollment_id: null, deal_id: null },
    { id: 't1', type: 'enrollment.stage_changed', payload: { from_stage_key: 'new', to_stage_key: 'strong', reason: null, campaign_id: 'camp-1' }, actor_kind: 'enricher', actor_user_id: null, created_at: '2026-12-01T10:00:00Z', company_id: 'co-1', enrollment_id: 'e1', deal_id: null },
  ];

  async function setup(rpc?: RpcHandler, timeline: ViewAnswer = entries) {
    return mockCrm(
      'member',
      rpc,
      viewRoutes({
        timeline,
        stages: [
          { pipeline_id: 'pipe-1', key: 'new', label: 'New lead' },
          { pipeline_id: 'pipe-1', key: 'strong', label: 'Strong match' },
        ],
        campaigns: [{ id: 'camp-1', pipeline_id: 'pipe-1' }],
        field_definitions: [{ entity: 'company', key: 'brand_name', label: 'Brand name', campaign_id: null }],
        members: [{ user_id: 'u1', email: 'anna@team.example' }],
      }),
    );
  }

  it('shows the history newest first under a heading, with stage and field labels and the author', async () => {
    const { crm } = await setup();
    render(CompanyTimeline, { props: { id: 'co-1' }, ...withCrm(crm) });
    expect(screen.getByRole('heading', { name: 'Timeline' })).toBeTruthy();
    await waitFor(() =>
      expect(screen.getAllByRole('listitem').map((li) => li.firstElementChild?.textContent)).toEqual([
        'Changed Brand name (Edited)',
        'Called, call back later',
        'Moved from New lead to Strong match',
      ]),
    );
    const items = screen.getAllByRole('listitem');
    expect(within(items[0] as HTMLElement).getByText(/^A teammate · /)).toBeTruthy();
    expect(within(items[1] as HTMLElement).getByText(/^Note · anna@team\.example · /)).toBeTruthy();
    expect(within(items[2] as HTMLElement).getByText(/^Automatic · /)).toBeTruthy();
  });

  it('adds a note to the subject', async () => {
    const { crm, calls } = await setup(() => ({ status: 200, body: 'note-1' }));
    render(CompanyTimeline, { props: { id: 'e1', subject: 'enrollment_id' }, ...withCrm(crm) });
    const add = screen.getByRole('button', { name: 'Add note' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    await fireEvent.update(screen.getByLabelText('Note'), '  Wants a demo  ');
    await fireEvent.click(add);
    await waitFor(() => expect(calls).toEqual([{ name: 'add_note', body: { p_subject: { enrollment_id: 'e1' }, p_text: 'Wants a demo' } }]));
    await waitFor(() => expect((screen.getByLabelText('Note') as HTMLTextAreaElement).value).toBe(''));
  });

  it('shows empty and error states', async () => {
    const empty = await setup(undefined, []);
    render(CompanyTimeline, { props: { id: 'co-1' }, ...withCrm(empty.crm) });
    expect(await screen.findByText('Nothing has happened here yet.')).toBeTruthy();

    const failing = await setup(undefined, viewFailure());
    render(CompanyTimeline, { props: { id: 'co-1' }, ...withCrm(failing.crm) });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('ContactList', () => {
  const contacts = [
    { id: 'c1', full_name: 'Anna Kovacs', role: 'CEO', email: 'anna@shop.example', phone_e164: '+3612345678', email_status: 'valid', is_primary: true, kind: 'person' },
    { id: 'c2', full_name: null, role: null, email: 'info@shop.example', phone_e164: null, email_status: 'bounced', is_primary: false, kind: 'generic' },
  ];

  async function setup(rpc?: RpcHandler, rows: ViewAnswer = contacts) {
    return mockCrm('member', rpc, viewRoutes({ contacts: rows }));
  }

  it('lists contacts with the primary marked and makes another one primary', async () => {
    const { crm, calls } = await setup();
    render(ContactList, { props: { companyId: 'co-1' }, ...withCrm(crm) });
    const anna = (await screen.findByText('Anna Kovacs')).closest('li') as HTMLElement;
    expect(within(anna).getByText('Primary')).toBeTruthy();
    expect(within(anna).queryByRole('button', { name: 'Make primary' })).toBeNull();
    const info = screen.getByText('info@shop.example').closest('li') as HTMLElement;
    expect(within(info).getByText('Bounced')).toBeTruthy();
    await fireEvent.click(within(info).getByRole('button', { name: 'Make primary' }));
    await waitFor(() => expect(calls).toEqual([{ name: 'set_primary_contact', body: { p_company_id: 'co-1', p_contact_id: 'c2' } }]));
  });

  it('adds a contact to the company', async () => {
    const { crm, calls } = await setup(() => ({ status: 200, body: 'c9' }));
    render(ContactList, { props: { companyId: 'co-1' }, ...withCrm(crm) });
    await fireEvent.click(await screen.findByRole('button', { name: 'Add contact' }));
    await fireEvent.update(screen.getByLabelText('Name'), 'Bela Nagy');
    await fireEvent.update(screen.getByLabelText('Email'), 'bela@shop.example');
    await fireEvent.click(screen.getAllByRole('button', { name: 'Add contact' }).at(-1) as HTMLElement);
    await waitFor(() =>
      expect(calls).toEqual([{ name: 'upsert_contact', body: { p_values: { company_id: 'co-1', full_name: 'Bela Nagy', email: 'bela@shop.example' } } }]),
    );
  });

  it('edits only the changed values of a contact', async () => {
    const { crm, calls } = await setup(() => ({ status: 200, body: 'c1' }));
    render(ContactList, { props: { companyId: 'co-1' }, ...withCrm(crm) });
    const anna = (await screen.findByText('Anna Kovacs')).closest('li') as HTMLElement;
    await fireEvent.click(within(anna).getByRole('button', { name: 'Edit' }));
    await fireEvent.update(screen.getByLabelText('Role'), 'Founder');
    await fireEvent.update(screen.getByLabelText('Phone'), '');
    await fireEvent.click(screen.getByRole('button', { name: 'Save contact' }));
    await waitFor(() =>
      expect(calls).toEqual([{ name: 'upsert_contact', body: { p_values: { company_id: 'co-1', id: 'c1', role: 'Founder', phone_e164: null } } }]),
    );
  });

  it('shows the save error and the empty state', async () => {
    const { crm } = await setup(() => ({ status: 400, body: { code: '22023', message: 'contact_belongs_to_other_company', details: '' } }), []);
    render(ContactList, { props: { companyId: 'co-1' }, ...withCrm(crm) });
    expect(await screen.findByText('No contacts yet.')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Add contact' }));
    await fireEvent.update(screen.getByLabelText('Email'), 'x@other.example');
    await fireEvent.click(screen.getAllByRole('button', { name: 'Add contact' }).at(-1) as HTMLElement);
    expect((await screen.findByRole('alert')).textContent).toBe('This contact belongs to another company.');
  });
});

describe('CompanyData', () => {
  const company = { id: 'co-1', name: 'Shop', legal_name: 'Shop Ltd', tax_no: null, attributes: { brand_name: 'Shopy' }, updated_at: '2026-12-01' };
  const facts = [
    { id: 'f1', field_key: 'brand_name', value: 'Shopy', source: 'manual', source_url: null, observed_at: '2026-12-02T00:00:00Z', priority: 5 },
    { id: 'f2', field_key: 'brand_name', value: 'Shop Brand', source: 'ai', source_url: null, observed_at: '2026-12-01T00:00:00Z', priority: 2 },
    { id: 'f3', field_key: 'legal_name', value: 'Shop Ltd', source: 'registry', source_url: 'https://registry.example/1', observed_at: '2026-12-01T00:00:00Z', priority: 3 },
  ];
  const definitions = [{ id: 'd1', key: 'brand_name', label: 'Brand name', type: 'text', options: {}, entity: 'company', campaign_id: null }];

  it('shows each field with its winning source and the other values on demand', async () => {
    const { crm } = await mockCrm('member', undefined, viewRoutes({ company_detail: [company], facts, field_definitions: definitions }));
    render(CompanyData, { props: { companyId: 'co-1' }, ...withCrm(crm) });
    expect(await screen.findByText('Brand name')).toBeTruthy();
    expect(screen.getByText('Edited')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Registry' }).getAttribute('href')).toBe('https://registry.example/1');
    expect(screen.getByText('Name')).toBeTruthy();
    expect(screen.queryByText('Tax number')).toBeNull();
    expect(screen.queryByText('Shop Brand')).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: '1 other values' }));
    expect(screen.getByText('Shop Brand')).toBeTruthy();
    expect(screen.getByText('AI')).toBeTruthy();
  });

  it('shows empty and error states', async () => {
    const empty = await mockCrm('member', undefined, viewRoutes({ company_detail: [] }));
    render(CompanyData, { props: { companyId: 'co-1' }, ...withCrm(empty.crm) });
    expect(await screen.findByText('No data yet.')).toBeTruthy();

    const failing = await mockCrm('member', undefined, viewRoutes({ company_detail: viewFailure() }));
    render(CompanyData, { props: { companyId: 'co-1' }, ...withCrm(failing.crm) });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
