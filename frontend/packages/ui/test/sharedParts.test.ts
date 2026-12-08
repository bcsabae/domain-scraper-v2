import { fireEvent, render, screen, waitFor, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { ActionButton, CellText, FieldValue, NoticeHost, ReasonDialog, StatusChip } from '../src';
import { mockCrm } from './mockCrm';

describe('StatusChip', () => {
  it('gives the retry icon a tooltip naming what it retries', () => {
    render(StatusChip, { props: { status: 'failed', label: 'Crawl', retryable: true } });
    expect(screen.getByRole('button', { name: 'Retry Crawl' }).getAttribute('title')).toBe('Retry Crawl');
  });

  it('can leave out the label prefix when a column header already says it', () => {
    render(StatusChip, { props: { status: 'done', label: 'Crawl', showLabel: false } });
    expect(screen.queryByText('Crawl:')).toBeNull();
  });

  it('can show the failure reason next to the chip, but only when it failed', async () => {
    const { rerender } = render(StatusChip, { props: { status: 'failed', label: 'Crawl', detail: 'The crawl took too long.' } });
    expect(screen.getByText('The crawl took too long.')).toBeTruthy();
    await rerender({ status: 'done', label: 'Crawl', detail: 'The crawl took too long.' });
    expect(screen.queryByText('The crawl took too long.')).toBeNull();
  });
});

describe('ReasonDialog', () => {
  it('shows a description and labels the free-text box of "Other…"', async () => {
    render(ReasonDialog, { props: { open: true, title: 'Move 2 leads to Lost?', description: 'Why not?', choices: ['Too small'] } });
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Why not?')).toBeTruthy();
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    await fireEvent.update(within(dialog).getByRole('combobox', { name: 'Reason' }), '__other');
    expect(within(dialog).getByText('Other reason')).toBeTruthy();
    expect(within(dialog).getByRole('textbox', { name: 'Other reason' })).toBeTruthy();
  });

  it('labels the box with the reason label when there are no choices', async () => {
    render(ReasonDialog, { props: { open: true, title: 'Add a note', label: 'Note', required: true } });
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Note')).toBeTruthy();
    expect(within(dialog).getByRole('textbox', { name: 'Note' })).toBeTruthy();
  });
});

describe('ActionButton', () => {
  it('shows its done notice after the action succeeds', async () => {
    const { crm, calls } = await mockCrm('member', () => ({ body: 1 }));
    render(NoticeHost, { global: { plugins: [crm] } });
    render(ActionButton, {
      props: { action: 'queue_crawl', args: { p_company_ids: ['c1'] }, doneNotice: 'Crawl queued.' },
      slots: { default: 'Crawl' },
      global: { plugins: [crm] },
    });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Crawl' }) as HTMLButtonElement).disabled).toBe(false));
    await fireEvent.click(screen.getByRole('button', { name: 'Crawl' }));
    expect(await screen.findByText('Crawl queued.')).toBeTruthy();
    expect(calls).toEqual([{ name: 'queue_crawl', body: { p_company_ids: ['c1'] } }]);
  });

  it('shows no notice when the action fails', async () => {
    const { crm } = await mockCrm('member', () => ({ status: 400, body: { code: '23514', message: 'x', details: '', hint: null } }));
    render(NoticeHost, { global: { plugins: [crm] } });
    render(ActionButton, {
      props: { action: 'queue_crawl', args: { p_company_ids: ['c1'] }, doneNotice: 'Crawl queued.' },
      slots: { default: 'Crawl' },
      global: { plugins: [crm] },
    });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Crawl' }) as HTMLButtonElement).disabled).toBe(false));
    await fireEvent.click(screen.getByRole('button', { name: 'Crawl' }));
    expect((await screen.findByRole('alert')).textContent).toBe('This cannot be done with these values.');
    expect(screen.queryByText('Crawl queued.')).toBeNull();
  });
});

describe('table cell truncation', () => {
  it('truncates text with the full text as a tooltip, and shows a dash when empty', () => {
    render(CellText, { props: { text: 'A very long company name' } });
    const cell = screen.getByText('A very long company name');
    expect(cell.getAttribute('title')).toBe('A very long company name');
    expect(cell.className).toContain('truncate');
    render(CellText, { props: { text: null } });
    expect(screen.getByText('—').getAttribute('title')).toBeNull();
  });

  it('applies the same rule to a field value when asked', () => {
    render(FieldValue, { props: { definition: { type: 'text' }, value: 'Outdoor Gear', truncate: true } });
    const value = screen.getByText('Outdoor Gear');
    expect(value.getAttribute('title')).toBe('Outdoor Gear');
    expect(value.className).toContain('truncate');
    render(FieldValue, { props: { definition: { type: 'text' }, value: 'Plain' } });
    expect(screen.getByText('Plain').getAttribute('title')).toBeNull();
  });
});
