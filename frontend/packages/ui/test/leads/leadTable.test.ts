import { fireEvent, render, screen, waitFor, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { isTriageStage } from '@crm/vue';
import { LeadTable } from '../../src';
import { boardCrm } from './boardCrm';
import { boardHandler, campaign, CAMPAIGN_ID, lead, type BoardSetup } from './fixtures';

async function renderTable(setup: BoardSetup, props: Record<string, unknown> = {}, slots: Record<string, string> = {}) {
  const api = await boardCrm('member', boardHandler(setup));
  const result = render(LeadTable, { props: { campaignId: CAMPAIGN_ID, ...props }, slots, global: { plugins: [api.crm] } });
  return { ...api, ...result };
}

const boardCalls = (calls: { kind: string; name: string; url: URL }[]) => calls.filter((c) => c.kind === 'view' && c.name === 'campaign_board');
const headers = () => screen.getAllByRole('columnheader').map((h) => h.textContent?.trim());

describe('LeadTable states', () => {
  it('shows loading, then the rows', async () => {
    await renderTable({ rows: [lead(1), lead(2)] });
    expect(screen.getByRole('status').textContent).toContain('Loading');
    expect(await screen.findByText('Company 1')).toBeTruthy();
    expect(screen.getByText('Company 2')).toBeTruthy();
    expect(screen.getByText('2 leads · page 1 of 1')).toBeTruthy();
  });

  it('shows the empty text', async () => {
    await renderTable({ rows: [] }, { emptyText: 'No leads to triage.' });
    expect(await screen.findByText('No leads to triage.')).toBeTruthy();
  });

  it('shows the error with a retry', async () => {
    let fail = true;
    const { calls } = await renderTable({
      board: () => (fail ? { status: 500, body: { code: 'XX000', message: 'boom', details: '', hint: null } } : { body: [lead(1)], total: 1 }),
    });
    expect((await screen.findByRole('alert')).textContent).toContain('Something went wrong.');
    fail = false;
    await fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Company 1')).toBeTruthy();
    expect(boardCalls(calls).length).toBeGreaterThanOrEqual(2);
  });
});

describe('LeadTable reading', () => {
  it('pages through the board', async () => {
    const rows = Array.from({ length: 60 }, (_, i) => lead(i + 1));
    const { calls } = await renderTable({ rows }, { pageSize: 25 });
    expect(await screen.findByText('60 leads · page 1 of 3')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Company 26')).toBeTruthy();
    expect(screen.getByText('60 leads · page 2 of 3')).toBeTruthy();
    const last = boardCalls(calls).at(-1)?.url;
    expect(last?.searchParams.get('offset')).toBe('25');
    expect(last?.searchParams.get('limit')).toBe('25');
  });

  it('filters by campaign and the chosen stages, sorted with a stable tie-breaker', async () => {
    const { calls } = await renderTable({ rows: [lead(1)] }, { stageFilter: isTriageStage, filters: [{ column: 'crawl_status', op: 'eq', value: 'done' }] });
    await screen.findByText('Company 1');
    const url = boardCalls(calls).at(-1)?.url;
    expect(url?.searchParams.get('campaign_id')).toBe(`eq.${CAMPAIGN_ID}`);
    expect(url?.searchParams.get('stage_key')).toBe('in.(new,strong,needs_check,dead)');
    expect(url?.searchParams.get('crawl_status')).toBe('eq.done');
    expect(url?.searchParams.get('order')).toBe('stage_position.asc,company_name.asc,id.asc');
  });

  it('sorts by a column header', async () => {
    const { calls, emitted } = await renderTable({ rows: [lead(1)] });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('button', { name: 'Company' }));
    await waitFor(() => expect(boardCalls(calls).at(-1)?.url.searchParams.get('order')).toBe('company_name.asc,id.asc'));
    await fireEvent.click(screen.getByRole('button', { name: 'Company' }));
    await waitFor(() => expect(boardCalls(calls).at(-1)?.url.searchParams.get('order')).toBe('company_name.desc,id.asc'));
    expect(emitted('update:sort')).toEqual([['company_name'], ['company_name.desc']]);
  });

  it('renders field columns from the field definitions', async () => {
    await renderTable({ rows: [lead(1, { company_attributes: { brand_name: 'Brandy' } })] }, { columns: ['company_name', 'company.brand_name'] });
    expect(await screen.findByText('Brandy')).toBeTruthy();
    expect(headers()).toEqual(['', 'Company', 'Brand name']);
  });

  it('lets a slot override a cell and add a column, and reports row clicks', async () => {
    const { emitted } = await renderTable(
      { rows: [lead(1)] },
      { columns: ['company_name', 'actions'], extraColumns: [{ id: 'actions', label: 'Actions' }], selectable: false },
      { 'cell-company_name': '<template #cell-company_name="{ row }">Custom {{ row.domain }}</template>', 'cell-actions': '<template #cell-actions>Open</template>' },
    );
    expect(await screen.findByText('Custom company1.example')).toBeTruthy();
    expect(headers()).toEqual(['Company', 'Actions']);
    await fireEvent.click(screen.getByText('Open'));
    expect(((emitted('rowClick') as unknown[][])[0]?.[0] as { id: string }).id).toBe('lead-1');
  });

  it('retries a failed crawl from its status chip', async () => {
    const { rpcCalls } = await renderTable({
      rows: [lead(1, { crawl_status: 'failed', crawl_error: 'blocked' })],
      rpc: () => ({ body: 1 }),
    });
    await fireEvent.click(await screen.findByRole('button', { name: 'Retry Crawl' }));
    await waitFor(() => expect(rpcCalls()).toEqual([{ name: 'queue_crawl', body: { p_company_ids: ['company-1'] } }]));
  });

  it('says so when a single retry queues nothing', async () => {
    await renderTable({ rows: [lead(1, { crawl_status: 'empty' })], rpc: () => ({ body: 0 }) });
    await fireEvent.click(await screen.findByRole('button', { name: 'Retry Crawl' }));
    expect(await screen.findByText(/Nothing was queued/)).toBeTruthy();
  });

  it('retries a failed enrichment with its enricher', async () => {
    const { rpcCalls } = await renderTable({
      rows: [lead(1, { latest_enrichments: { 'enr-9': { name: 'Qualifier', kind: 'ai_prompt', status: 'dead', last_error: 'timeout', updated_at: '2026-12-02T10:06:00Z' } } })],
      rpc: () => ({ body: 1 }),
    });
    await fireEvent.click(await screen.findByRole('button', { name: 'Retry Qualifier' }));
    await waitFor(() => expect(rpcCalls()).toEqual([{ name: 'run_enricher', body: { p_enricher_id: 'enr-9', p_company_ids: ['company-1'] } }]));
  });
});

describe('LeadTable selection and bulk actions', () => {
  async function chooseTarget(stageKey: string) {
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    await within(bar).findByRole('option', { name: 'Qualified' });
    await fireEvent.update(within(bar).getByRole('combobox', { name: 'Target stage' }), stageKey);
    await fireEvent.click(within(bar).getByRole('button', { name: 'Move' }));
    return bar;
  }

  const submitMove = async () => fireEvent.click((await screen.findAllByRole('button', { name: 'Move' })).at(-1) as HTMLElement);
  const refused = (code: string, message: string, status = 400) => ({ status, body: { code, message, details: '', hint: null } });

  it('moves the selected leads with an optional reason, skipping those already in the stage', async () => {
    const { rpcCalls } = await renderTable({ rows: [lead(1), lead(2, { stage_key: 'qualified' }), lead(3)] });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    const bar = await chooseTarget('qualified');
    expect(await screen.findByText('Move 2 leads to Qualified')).toBeTruthy();
    await fireEvent.update(screen.getByRole('textbox', { name: 'Reason' }), 'Good fit');
    await submitMove();
    expect(await within(bar).findByText('Moved 2 leads. 1 already there.')).toBeTruthy();
    expect(rpcCalls()).toEqual([
      { name: 'move_stage', body: { p_enrollment_id: 'lead-1', p_stage_key: 'qualified', p_reason: 'Good fit' } },
      { name: 'move_stage', body: { p_enrollment_id: 'lead-3', p_stage_key: 'qualified', p_reason: 'Good fit' } },
    ]);
    expect(within(bar).getByText('0 leads selected')).toBeTruthy();
  });

  it('sends no reason when none is given', async () => {
    const { rpcCalls } = await renderTable({ rows: [lead(1)] });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select Company 1' }));
    await chooseTarget('qualified');
    await submitMove();
    await waitFor(() => expect(rpcCalls()).toEqual([{ name: 'move_stage', body: { p_enrollment_id: 'lead-1', p_stage_key: 'qualified' } }]));
  });

  it('asks for the reason a stage requires', async () => {
    const { rpcCalls } = await renderTable({ rows: [lead(1)] }, { stageReasons: { disqualified: { title: 'Why disqualify?', required: true, choices: ['Too small'] } } });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select Company 1' }));
    await chooseTarget('disqualified');
    expect(await screen.findByText('Why disqualify?')).toBeTruthy();
    const submit = (await screen.findAllByRole('button', { name: 'Move' })).at(-1) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    await fireEvent.update(within(screen.getByRole('dialog')).getByRole('combobox'), 'Too small');
    await fireEvent.click(submit);
    await waitFor(() => expect(rpcCalls()).toEqual([{ name: 'move_stage', body: { p_enrollment_id: 'lead-1', p_stage_key: 'disqualified', p_reason: 'Too small' } }]));
  });

  it('uses the reasons configured on the campaign when none are passed', async () => {
    const { rpcCalls } = await renderTable({
      rows: [lead(1)],
      view: { outcome_reasons: { disqualified: { title: 'Why disqualify?', required: true, choices: ['Too small'] } } },
    });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select Company 1' }));
    await chooseTarget('disqualified');
    expect(await screen.findByText('Why disqualify?')).toBeTruthy();
    const submit = (await screen.findAllByRole('button', { name: 'Move' })).at(-1) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    await fireEvent.update(within(screen.getByRole('dialog')).getByRole('combobox'), 'Too small');
    await fireEvent.click(submit);
    await waitFor(() => expect(rpcCalls()).toEqual([{ name: 'move_stage', body: { p_enrollment_id: 'lead-1', p_stage_key: 'disqualified', p_reason: 'Too small' } }]));
  });

  it('keeps only the leads that could not be moved selected', async () => {
    await renderTable({
      rows: [lead(1), lead(2), lead(3)],
      rpc: (call) => (call.body.p_enrollment_id === 'lead-2' ? refused('P0002', 'enrollment_not_found', 404) : undefined),
    });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    const bar = await chooseTarget('dead');
    await submitMove();
    expect(await within(bar).findByText('Moved 2 leads. 1 failed: This record no longer exists. Reload the list.')).toBeTruthy();
    expect(within(bar).getByText('1 lead selected')).toBeTruthy();
    await waitFor(() => expect((screen.getByRole('checkbox', { name: 'Select Company 2' }) as HTMLInputElement).checked).toBe(true));
    expect((screen.getByRole('checkbox', { name: 'Select Company 1' }) as HTMLInputElement).checked).toBe(false);
  });

  it('stops the loop when the role is refused and says so', async () => {
    const { rpcCalls } = await renderTable({
      rows: [lead(1), lead(2), lead(3)],
      rpc: (call) => (call.body.p_enrollment_id === 'lead-2' ? refused('42501', 'forbidden', 403) : undefined),
    });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    const bar = await chooseTarget('dead');
    await submitMove();
    expect(await within(bar).findByText('Moved 1 lead, then stopped: Your role is not allowed to do this.')).toBeTruthy();
    expect(rpcCalls().map((c) => c.body.p_enrollment_id)).toEqual(['lead-1', 'lead-2']);
    expect(within(bar).getByText('2 leads selected')).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: 'Select Company 1', hidden: true }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole('checkbox', { name: 'Select Company 3', hidden: true }) as HTMLInputElement).checked).toBe(true);
  });

  it('judges "already in the stage" by the current row, not the stage at selection time', async () => {
    const rows = [lead(1), lead(2)];
    await renderTable({ rows });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select Company 1' }));
    rows[0] = lead(1, { stage_key: 'dead', stage_label: 'Dead', stage_kind: 'lost' });
    await fireEvent.click(screen.getByRole('button', { name: 'Company' }));
    await waitFor(() => expect(screen.getAllByRole('row').some((r) => r.textContent?.includes('Company 1') && r.textContent.includes('Dead'))).toBe(true));
    const bar = await chooseTarget('dead');
    expect(await within(bar).findByText('All selected leads are already in Dead.')).toBeTruthy();
  });

  it('goes back to the previous page when a move empties the last one', async () => {
    const rows = [lead(1), lead(2), lead(3)];
    await renderTable({
      rows,
      rpc: (call) => {
        if (call.name === 'move_stage') rows.splice(rows.findIndex((r) => r.id === call.body.p_enrollment_id), 1);
        return undefined;
      },
    }, { pageSize: 2 });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Company 3')).toBeTruthy();
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    await chooseTarget('qualified');
    await submitMove();
    expect(await screen.findByText('2 leads · page 1 of 1')).toBeTruthy();
    expect(await screen.findByText('Company 1')).toBeTruthy();
  });

  it('crawls the selected companies again in one call', async () => {
    const { rpcCalls } = await renderTable({ rows: [lead(1), lead(2), lead(3, { company_id: 'company-1' })], rpc: () => ({ body: 1 }) });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    await fireEvent.click(within(bar).getByRole('button', { name: 'Crawl again' }));
    expect(await within(bar).findByText('Queued 1 job.')).toBeTruthy();
    expect(rpcCalls()).toEqual([{ name: 'queue_crawl', body: { p_company_ids: ['company-1', 'company-2'] } }]);
  });

  it('re-runs an enricher for the selection', async () => {
    const { rpcCalls } = await renderTable({ rows: [lead(1)], rpc: () => ({ body: 0 }) });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select Company 1' }));
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    await fireEvent.update(await within(bar).findByRole('combobox', { name: 'Enricher' }), 'enricher-1');
    await fireEvent.click(within(bar).getByRole('button', { name: 'Run' }));
    expect(await within(bar).findByText(/Nothing was queued/)).toBeTruthy();
    expect(rpcCalls()).toEqual([{ name: 'run_enricher', body: { p_enricher_id: 'enricher-1', p_company_ids: ['company-1'] } }]);
  });

  it('offers a slot for custom bulk actions with the selection', async () => {
    await renderTable({ rows: [lead(1)] }, {}, { 'bulk-actions': '<template #bulk-actions="{ selection }"><span>custom for {{ selection.length }}</span></template>' });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select Company 1' }));
    expect(screen.getByText('custom for 1')).toBeTruthy();
  });
});

describe('LeadTable presets', () => {
  const view = { theme: 'kept', presets: [{ name: 'Short', columns: ['company_name', 'stage'], sort: 'updated_at.desc' }] };

  it('applies a saved preset', async () => {
    const { calls, emitted } = await renderTable({ rows: [lead(1)], view }, { selectable: false });
    await screen.findByText('Company 1');
    await fireEvent.update(await screen.findByRole('combobox', { name: 'Column preset' }), 'Short');
    await waitFor(() => expect(headers()).toEqual(['Company', 'Stage']));
    expect(emitted('update:columns')).toEqual([[['company_name', 'stage']]]);
    await waitFor(() => expect(boardCalls(calls).at(-1)?.url.searchParams.get('order')).toBe('updated_at.desc,id.asc'));
  });

  it('saves the shown columns as a preset, keeping the rest of the view', async () => {
    const { rpcCalls } = await renderTable({ rows: [lead(1)], view }, { columns: ['company_name', 'crawl'], selectable: false });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('button', { name: 'Save preset' }));
    await fireEvent.update(await screen.findByRole('textbox', { name: 'Preset name' }), ' Crawl check ');
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(rpcCalls()).toEqual([
        {
          name: 'update_campaign',
          body: {
            p_id: CAMPAIGN_ID,
            p_values: {
              view: {
                theme: 'kept',
                presets: [
                  { name: 'Short', columns: ['company_name', 'stage'], sort: 'updated_at.desc' },
                  { name: 'Crawl check', columns: ['company_name', 'crawl'], sort: 'stage_position,company_name' },
                ],
              },
            },
          },
        },
      ]),
    );
  });

  it('deletes the applied preset after confirming', async () => {
    const { rpcCalls } = await renderTable({ rows: [lead(1)], view }, { selectable: false });
    await screen.findByText('Company 1');
    await fireEvent.update(await screen.findByRole('combobox', { name: 'Column preset' }), 'Short');
    await fireEvent.click(screen.getByRole('button', { name: 'Delete preset' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(rpcCalls()).toEqual([{ name: 'update_campaign', body: { p_id: CAMPAIGN_ID, p_values: { view: { theme: 'kept', presets: [] } } } }]));
  });

  it('shows each preset with its sort and forgets the applied one once the columns change', async () => {
    await renderTable({ rows: [lead(1)], view }, { selectable: false });
    await screen.findByText('Company 1');
    const picker = (await screen.findByRole('combobox', { name: 'Column preset' })) as HTMLSelectElement;
    expect(await screen.findByRole('option', { name: 'Short (Updated ↓)' })).toBeTruthy();
    await fireEvent.update(picker, 'Short');
    expect(screen.getByRole('button', { name: 'Delete preset' })).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Company' }));
    await waitFor(() => expect(picker.value).toBe(''));
    expect(screen.queryByRole('button', { name: 'Delete preset' })).toBeNull();
  });

  it('forgets the applied preset when the campaign changes', async () => {
    const { rerender } = await renderTable({ rows: [lead(1)], view }, { selectable: false });
    await screen.findByText('Company 1');
    const picker = (await screen.findByRole('combobox', { name: 'Column preset' })) as HTMLSelectElement;
    await screen.findByRole('option', { name: 'Short (Updated ↓)' });
    await fireEvent.update(picker, 'Short');
    expect(picker.value).toBe('Short');
    await rerender({ campaignId: 'camp-2' });
    await waitFor(() => expect(picker.value).toBe(''));
  });

  it('cannot save before the campaign has loaded', async () => {
    await renderTable({ rows: [lead(1)], campaigns: () => [] }, { selectable: false });
    await screen.findByText('Company 1');
    expect((screen.getByRole('button', { name: 'Save preset' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('does not save when the fresh campaign read finds nothing', async () => {
    let reads = 0;
    const { rpcCalls } = await renderTable({ rows: [lead(1)], view, campaigns: () => (++reads === 1 ? [campaign(view)] : []) }, { selectable: false });
    await screen.findByText('Company 1');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Save preset' }) as HTMLButtonElement).disabled).toBe(false));
    await fireEvent.click(screen.getByRole('button', { name: 'Save preset' }));
    await fireEvent.update(await screen.findByRole('textbox', { name: 'Preset name' }), 'Lost');
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('This campaign no longer exists. Reload the list.')).toBeTruthy();
    expect(rpcCalls()).toEqual([]);
  });

  it('chooses and orders columns', async () => {
    const { emitted } = await renderTable({ rows: [lead(1)] }, { columns: ['company_name', 'domain'], selectable: false });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('button', { name: 'Columns' }));
    await fireEvent.click(await screen.findByRole('checkbox', { name: 'Brand name' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Move Domain later' }));
    expect(emitted('update:columns')).toEqual([[['company_name', 'domain', 'company.brand_name']], [['company_name', 'company.brand_name', 'domain']]]);
  });
});
