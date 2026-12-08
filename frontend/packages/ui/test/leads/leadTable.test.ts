import { fireEvent, render, screen, waitFor, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { isTriageStage } from '@crm/vue';
import { LeadTable } from '../../src';
import { mockCrm } from '../mockCrm';
import { boardHandler, campaign, CAMPAIGN_ID, lead, showNotices, type BoardSetup } from './fixtures';

async function renderTable(setup: BoardSetup, props: Record<string, unknown> = {}, slots: Record<string, string> = {}) {
  const handler = boardHandler(setup);
  const api = await mockCrm('member', handler, handler);
  const result = render(LeadTable, { props: { campaignId: CAMPAIGN_ID, ...props }, slots, global: { plugins: [api.crm] } });
  showNotices(api.crm);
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

  it('fills the window below its top, so the page does not scroll', async () => {
    await renderTable({ rows: [lead(1)] }, { fill: true, fillGap: 24 });
    await screen.findByText('Company 1');
    expect(screen.getByTestId('lead-table-scroll').style.maxHeight).toBe(`${window.innerHeight - 26}px`);
  });

  it('shows the empty text', async () => {
    await renderTable({ rows: [] }, { emptyText: 'No leads to triage.' });
    expect(await screen.findByText('No leads to triage.')).toBeTruthy();
  });

  it('shows the error with a retry', async () => {
    let fail = true;
    const { log } = await renderTable({
      board: () => (fail ? { status: 500, body: { code: 'XX000', message: 'boom', details: '', hint: null } } : { body: [lead(1)], total: 1 }),
    });
    expect((await screen.findByRole('alert')).textContent).toContain('Something went wrong.');
    fail = false;
    await fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Company 1')).toBeTruthy();
    expect(boardCalls(log).length).toBeGreaterThanOrEqual(2);
  });
});

describe('LeadTable reading', () => {
  it('pages through the board', async () => {
    const rows = Array.from({ length: 60 }, (_, i) => lead(i + 1));
    const { log } = await renderTable({ rows }, { pageSize: 25 });
    expect(await screen.findByText('60 leads · page 1 of 3')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Company 26')).toBeTruthy();
    expect(screen.getByText('60 leads · page 2 of 3')).toBeTruthy();
    const last = boardCalls(log).at(-1)?.url;
    expect(last?.searchParams.get('offset')).toBe('25');
    expect(last?.searchParams.get('limit')).toBe('25');
  });

  it('filters by campaign and the chosen stages, sorted with a stable tie-breaker', async () => {
    const { log } = await renderTable({ rows: [lead(1)] }, { stageFilter: isTriageStage, filters: [{ column: 'crawl_status', op: 'eq', value: 'done' }] });
    await screen.findByText('Company 1');
    const url = boardCalls(log).at(-1)?.url;
    expect(url?.searchParams.get('campaign_id')).toBe(`eq.${CAMPAIGN_ID}`);
    expect(url?.searchParams.get('stage_key')).toBe('in.(new,strong,needs_check,dead)');
    expect(url?.searchParams.get('crawl_status')).toBe('eq.done');
    expect(url?.searchParams.get('order')).toBe('stage_position.asc,company_name.asc,id.asc');
  });

  it('sorts by a column header', async () => {
    const { log, emitted } = await renderTable({ rows: [lead(1)] });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('button', { name: 'Company' }));
    await waitFor(() => expect(boardCalls(log).at(-1)?.url.searchParams.get('order')).toBe('company_name.asc,id.asc'));
    await fireEvent.click(screen.getByRole('button', { name: 'Company' }));
    await waitFor(() => expect(boardCalls(log).at(-1)?.url.searchParams.get('order')).toBe('company_name.desc,id.asc'));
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
    const { calls } = await renderTable({
      rows: [lead(1, { crawl_status: 'failed', crawl_error: 'blocked' })],
      rpc: () => ({ body: 1 }),
    });
    await fireEvent.click(await screen.findByRole('button', { name: 'Retry Crawl' }));
    await waitFor(() => expect(calls).toEqual([{ name: 'queue_crawl', body: { p_company_ids: ['company-1'] } }]));
  });

  it('says so when a single retry queues nothing', async () => {
    await renderTable({ rows: [lead(1, { crawl_status: 'empty' })], rpc: () => ({ body: 0 }) });
    await fireEvent.click(await screen.findByRole('button', { name: 'Retry Crawl' }));
    expect(await screen.findByText(/Nothing was queued/)).toBeTruthy();
  });

  it('retries a failed enrichment with its enricher', async () => {
    const { calls } = await renderTable({
      rows: [lead(1, { latest_enrichments: { 'enr-9': { name: 'Qualifier', kind: 'ai_prompt', status: 'dead', last_error: 'timeout', updated_at: '2026-12-02T10:06:00Z' } } })],
      rpc: () => ({ body: 1 }),
    });
    await fireEvent.click(await screen.findByRole('button', { name: 'Retry Qualifier' }));
    await waitFor(() => expect(calls).toEqual([{ name: 'run_enricher', body: { p_enricher_id: 'enr-9', p_company_ids: ['company-1'] } }]));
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
    const { calls } = await renderTable({ rows: [lead(1), lead(2, { stage_key: 'qualified' }), lead(3)] });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    await chooseTarget('qualified');
    expect(await screen.findByText('Move 2 leads to Qualified?')).toBeTruthy();
    await fireEvent.update(screen.getByRole('textbox', { name: 'Reason' }), 'Good fit');
    await submitMove();
    expect(await screen.findByText('Moved 2 leads to Qualified. 1 already there.')).toBeTruthy();
    expect(calls).toEqual([
      { name: 'move_stage', body: { p_enrollment_id: 'lead-1', p_stage_key: 'qualified', p_reason: 'Good fit' } },
      { name: 'move_stage', body: { p_enrollment_id: 'lead-3', p_stage_key: 'qualified', p_reason: 'Good fit' } },
    ]);
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
  });

  it('sends no reason when none is given', async () => {
    const { calls } = await renderTable({ rows: [lead(1)] });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select Company 1' }));
    await chooseTarget('qualified');
    await submitMove();
    await waitFor(() => expect(calls).toEqual([{ name: 'move_stage', body: { p_enrollment_id: 'lead-1', p_stage_key: 'qualified' } }]));
  });

  it('asks for the reason a stage requires', async () => {
    const { calls } = await renderTable({ rows: [lead(1)] }, { stageReasons: { disqualified: { title: 'Why disqualify?', required: true, choices: ['Too small'] } } });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select Company 1' }));
    await chooseTarget('disqualified');
    expect(await screen.findByText('Why disqualify?')).toBeTruthy();
    const submit = (await screen.findAllByRole('button', { name: 'Move' })).at(-1) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    await fireEvent.update(within(screen.getByRole('dialog')).getByRole('combobox'), 'Too small');
    await fireEvent.click(submit);
    await waitFor(() => expect(calls).toEqual([{ name: 'move_stage', body: { p_enrollment_id: 'lead-1', p_stage_key: 'disqualified', p_reason: 'Too small' } }]));
  });

  it('uses the reasons configured on the campaign when none are passed', async () => {
    const { calls } = await renderTable({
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
    await waitFor(() => expect(calls).toEqual([{ name: 'move_stage', body: { p_enrollment_id: 'lead-1', p_stage_key: 'disqualified', p_reason: 'Too small' } }]));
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
    expect(await screen.findByText('Moved 2 leads to Dead. 1 failed: This record no longer exists. Reload the list.')).toBeTruthy();
    expect(within(bar).getByText('1 lead selected')).toBeTruthy();
    await waitFor(() => expect((screen.getByRole('checkbox', { name: 'Select Company 2' }) as HTMLInputElement).checked).toBe(true));
    expect((screen.getByRole('checkbox', { name: 'Select Company 1' }) as HTMLInputElement).checked).toBe(false);
  });

  it('stops the loop when the role is refused and says so', async () => {
    const { calls } = await renderTable({
      rows: [lead(1), lead(2), lead(3)],
      rpc: (call) => (call.body.p_enrollment_id === 'lead-2' ? refused('42501', 'forbidden', 403) : undefined),
    });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    const bar = await chooseTarget('dead');
    await submitMove();
    expect(await screen.findByText('Moved 1 lead to Dead, then stopped: Your role is not allowed to do this.')).toBeTruthy();
    expect(calls.map((c) => c.body.p_enrollment_id)).toEqual(['lead-1', 'lead-2']);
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
    await chooseTarget('dead');
    expect(await screen.findByText('All selected leads are already in Dead.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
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
    const { calls } = await renderTable({ rows: [lead(1), lead(2), lead(3, { company_id: 'company-1' })], rpc: () => ({ body: 1 }) });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    await fireEvent.click(within(bar).getByRole('button', { name: 'Crawl again' }));
    expect(await screen.findByText('Queued 1 job.')).toBeTruthy();
    expect(calls).toEqual([{ name: 'queue_crawl', body: { p_company_ids: ['company-1', 'company-2'] } }]);
  });

  it('re-runs an enricher for the selection', async () => {
    const { calls } = await renderTable({ rows: [lead(1)], rpc: () => ({ body: 0 }) });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select Company 1' }));
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    await fireEvent.update(await within(bar).findByRole('combobox', { name: 'Enricher' }), 'enricher-1');
    await fireEvent.click(within(bar).getByRole('button', { name: 'Run' }));
    expect(await screen.findByText(/Nothing was queued/)).toBeTruthy();
    expect(calls).toEqual([{ name: 'run_enricher', body: { p_enricher_id: 'enricher-1', p_company_ids: ['company-1'] } }]);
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
    const { log, emitted } = await renderTable({ rows: [lead(1)], view }, { selectable: false });
    await screen.findByText('Company 1');
    await fireEvent.update(await screen.findByRole('combobox', { name: 'Column preset' }), 'Short');
    await waitFor(() => expect(headers()).toEqual(['Company', 'Stage']));
    expect(emitted('update:columns')).toEqual([[['company_name', 'stage']]]);
    await waitFor(() => expect(boardCalls(log).at(-1)?.url.searchParams.get('order')).toBe('updated_at.desc,id.asc'));
  });

  it('saves the shown columns as a preset, keeping the rest of the view', async () => {
    const { calls } = await renderTable({ rows: [lead(1)], view }, { columns: ['company_name', 'crawl'], selectable: false });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('button', { name: 'Save preset' }));
    await fireEvent.update(await screen.findByRole('textbox', { name: 'Preset name' }), ' Crawl check ');
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls).toEqual([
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
    const { calls } = await renderTable({ rows: [lead(1)], view }, { selectable: false });
    await screen.findByText('Company 1');
    await fireEvent.update(await screen.findByRole('combobox', { name: 'Column preset' }), 'Short');
    await fireEvent.click(screen.getByRole('button', { name: 'Delete preset' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls).toEqual([{ name: 'update_campaign', body: { p_id: CAMPAIGN_ID, p_values: { view: { theme: 'kept', presets: [] } } } }]));
  });

  it('shows each preset with its sort and forgets the applied one once the columns change', async () => {
    await renderTable({ rows: [lead(1)], view }, { selectable: false });
    await screen.findByText('Company 1');
    const picker = (await screen.findByRole('combobox', { name: 'Column preset' })) as HTMLSelectElement;
    expect(await screen.findByRole('option', { name: 'Short (Updated ↓)' })).toBeTruthy();
    const remove = screen.getByRole('button', { name: 'Delete preset' }) as HTMLButtonElement;
    expect(remove.disabled).toBe(true);
    await fireEvent.update(picker, 'Short');
    expect(remove.disabled).toBe(false);
    await fireEvent.click(screen.getByRole('button', { name: 'Company' }));
    await waitFor(() => expect(picker.value).toBe(''));
    expect(remove.disabled).toBe(true);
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
    const { calls } = await renderTable({ rows: [lead(1)], view, campaigns: () => (++reads === 1 ? [campaign(view)] : []) }, { selectable: false });
    await screen.findByText('Company 1');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Save preset' }) as HTMLButtonElement).disabled).toBe(false));
    await fireEvent.click(screen.getByRole('button', { name: 'Save preset' }));
    await fireEvent.update(await screen.findByRole('textbox', { name: 'Preset name' }), 'Lost');
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('This campaign no longer exists. Reload the list.')).toBeTruthy();
    expect(calls).toEqual([]);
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

describe('LeadTable feedback and undo', () => {
  const bar = () => screen.queryByRole('region', { name: 'Bulk actions' });
  const undo = async () => fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));

  it('shows the bulk bar only while something is selected', async () => {
    await renderTable({ rows: [lead(1)] });
    await screen.findByText('Company 1');
    expect(bar()).toBeNull();
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select Company 1' }));
    expect(within(bar() as HTMLElement).getByText('1 lead selected')).toBeTruthy();
    await fireEvent.click(within(bar() as HTMLElement).getByRole('button', { name: 'Clear' }));
    expect(bar()).toBeNull();
  });

  it('names the count in the reason dialog and keeps the campaign prompt as its description', async () => {
    await renderTable({ rows: [lead(1), lead(2)], view: { outcome_reasons: { disqualified: { title: 'Why disqualify?', choices: ['Too small'] } } } });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    await within(bar() as HTMLElement).findByRole('option', { name: 'Qualified' });
    await fireEvent.update(within(bar() as HTMLElement).getByRole('combobox', { name: 'Target stage' }), 'disqualified');
    await fireEvent.click(within(bar() as HTMLElement).getByRole('button', { name: 'Move' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading').textContent).toBe('Move 2 leads to Disqualified?');
    expect(within(dialog).getByText('Why disqualify?')).toBeTruthy();
    await fireEvent.update(within(dialog).getByRole('combobox', { name: 'Reason' }), '__other');
    expect(within(dialog).getByText('Other reason')).toBeTruthy();
    expect(within(dialog).getByRole('textbox', { name: 'Other reason' })).toBeTruthy();
  });

  it('undoes a bulk move, putting each lead back in its own stage with its reason', async () => {
    const { calls } = await renderTable({
      rows: [lead(1), lead(2, { stage_key: 'disqualified', stage_label: 'Disqualified', stage_kind: 'lost', outcome_reason: 'Too small' })],
    });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    await within(bar() as HTMLElement).findByRole('option', { name: 'Qualified' });
    await fireEvent.update(within(bar() as HTMLElement).getByRole('combobox', { name: 'Target stage' }), 'qualified');
    await fireEvent.click(within(bar() as HTMLElement).getByRole('button', { name: 'Move' }));
    await fireEvent.click((await screen.findAllByRole('button', { name: 'Move' })).at(-1) as HTMLElement);
    expect(await screen.findByText('Moved 2 leads to Qualified.')).toBeTruthy();
    await undo();
    expect(await screen.findByText('Moved 2 leads back.')).toBeTruthy();
    expect(calls.slice(2)).toEqual([
      { name: 'move_stage', body: { p_enrollment_id: 'lead-1', p_stage_key: 'strong' } },
      { name: 'move_stage', body: { p_enrollment_id: 'lead-2', p_stage_key: 'disqualified', p_reason: 'Too small' } },
    ]);
  });

  it('says so when the undo fails', async () => {
    let moves = 0;
    await renderTable({
      rows: [lead(1)],
      rpc: () => (++moves > 1 ? { status: 404, body: { code: 'P0002', message: 'enrollment_not_found', details: '', hint: null } } : undefined),
    });
    await screen.findByText('Company 1');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Select Company 1' }));
    await within(bar() as HTMLElement).findByRole('option', { name: 'Qualified' });
    await fireEvent.update(within(bar() as HTMLElement).getByRole('combobox', { name: 'Target stage' }), 'qualified');
    await fireEvent.click(within(bar() as HTMLElement).getByRole('button', { name: 'Move' }));
    await fireEvent.click((await screen.findAllByRole('button', { name: 'Move' })).at(-1) as HTMLElement);
    await undo();
    expect((await screen.findByRole('alert')).textContent).toContain('Could not move 1 lead back: This record no longer exists. Reload the list.');
  });

  it('moves one row only after Move is pressed, names the lead and can undo', async () => {
    const { calls } = await renderTable(
      { rows: [lead(1, { stage_key: 'qualified', stage_label: 'Qualified', outcome_reason: 'Good fit' })] },
      { columns: ['company_name', 'stage_move'], selectable: false },
    );
    const select = (await screen.findByRole('combobox', { name: 'Move Company 1 to stage' })) as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('qualified'));
    const apply = screen.getByRole('button', { name: 'Move' }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    await fireEvent.update(select, 'dead');
    expect(calls).toEqual([]);
    await fireEvent.click(apply);
    expect(await screen.findByText('Moved Company 1 to Dead.')).toBeTruthy();
    await undo();
    expect(await screen.findByText('Moved Company 1 back.')).toBeTruthy();
    expect(calls).toEqual([
      { name: 'move_stage', body: { p_enrollment_id: 'lead-1', p_stage_key: 'dead' } },
      { name: 'move_stage', body: { p_enrollment_id: 'lead-1', p_stage_key: 'qualified', p_reason: 'Good fit' } },
    ]);
  });

  it('asks the reason for a row move and puts the choice back when cancelled', async () => {
    const { calls } = await renderTable(
      { rows: [lead(1)], view: { outcome_reasons: { disqualified: { title: 'Why disqualify?', required: true } } } },
      { columns: ['company_name', 'stage_move'], selectable: false },
    );
    const select = (await screen.findByRole('combobox', { name: 'Move Company 1 to stage' })) as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('strong'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fireEvent.update(select, 'disqualified');
    await fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Why disqualify?')).toBeTruthy();
    await fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(select.value).toBe('strong'));
    expect(calls).toEqual([]);
  });

  it('truncates long text cells with the full text as a tooltip', async () => {
    const name = 'A Very Long Company Name For Testing Truncation In Tables Incorporated';
    await renderTable({ rows: [lead(1, { company_name: name })] }, { columns: ['company_name'], selectable: false });
    const cell = await screen.findByText(name);
    expect(cell.getAttribute('title')).toBe(name);
    expect(cell.className).toContain('truncate');
  });
});

describe('LeadTable presets per table', () => {
  const view = {
    presets: [
      { name: 'Shared', columns: ['company_name'] },
      { name: 'Triage only', columns: ['company_name', 'crawl'], table: 'triage' },
      { name: 'Progress only', columns: ['company_name', 'contact'], table: 'in_progress' },
    ],
  };
  const optionNames = () => [...(screen.getByRole('combobox', { name: 'Column preset' }) as HTMLSelectElement).options].map((o) => o.value).filter(Boolean);

  it('lists only its own and the shared presets', async () => {
    await renderTable({ rows: [lead(1)], view }, { selectable: false, tableId: 'triage' });
    await screen.findByRole('option', { name: 'Triage only' });
    expect(optionNames()).toEqual(['Shared', 'Triage only']);
  });

  it('saves a preset for its own table', async () => {
    const { calls } = await renderTable({ rows: [lead(1)], view }, { selectable: false, tableId: 'in_progress', columns: ['company_name', 'domain'] });
    await screen.findByRole('option', { name: 'Progress only' });
    await fireEvent.click(screen.getByRole('button', { name: 'Save preset' }));
    await fireEvent.update(await screen.findByRole('textbox', { name: 'Preset name' }), 'Wide');
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    const saved = (calls[0]?.body.p_values as { view: { presets: unknown[] } }).view.presets;
    expect(saved.at(-1)).toEqual({ name: 'Wide', columns: ['company_name', 'domain'], sort: 'stage_position,company_name', table: 'in_progress' });
  });
});
