import { fireEvent, render, screen, waitFor } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { ActionButton } from '../src';
import { mockCrm } from './mockCrm';

const global = (crm: Awaited<ReturnType<typeof mockCrm>>['crm']) => ({ global: { plugins: [crm] } });

describe('ActionButton', () => {
  it('calls the RPC with its arguments and reports done', async () => {
    const { crm, calls } = await mockCrm('member', () => ({ status: 200, body: 3 }));
    const { emitted } = render(ActionButton, {
      props: { action: 'queue_crawl', args: { p_company_ids: ['c1'] } },
      slots: { default: 'Crawl again' },
      ...global(crm),
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Crawl again' }));
    await waitFor(() => expect(emitted('done')).toEqual([[3]]));
    expect(calls).toEqual([{ name: 'queue_crawl', body: { p_company_ids: ['c1'] } }]);
  });

  it('asks for confirmation first', async () => {
    const { crm, calls } = await mockCrm('member');
    render(ActionButton, {
      props: { action: 'archive', args: { p_entity: 'company', p_id: 'c1' }, confirm: { title: 'Archive this company?', confirmLabel: 'Archive', destructive: true } },
      slots: { default: 'Archive' },
      ...global(crm),
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect(calls).toEqual([]);
    expect(await screen.findByText('Archive this company?')).toBeTruthy();
    const buttons = screen.getAllByRole('button', { name: 'Archive' });
    await fireEvent.click(buttons[buttons.length - 1] as HTMLElement);
    await waitFor(() => expect(calls).toEqual([{ name: 'archive', body: { p_entity: 'company', p_id: 'c1' } }]));
  });

  it('adds the reason to the arguments', async () => {
    const { crm, calls } = await mockCrm('member');
    render(ActionButton, {
      props: {
        action: 'move_stage',
        args: { p_enrollment_id: 'e1', p_stage_key: 'disqualified' },
        reason: { arg: 'p_reason' as never, title: 'Why disqualify?', required: true, choices: ['No webshop', 'Too small'], submitLabel: 'Disqualify' },
      },
      slots: { default: 'Disqualify' },
      ...global(crm),
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Disqualify' }));
    const submit = await screen.findAllByRole('button', { name: 'Disqualify' });
    expect((submit[submit.length - 1] as HTMLButtonElement).disabled).toBe(true);
    await fireEvent.update(screen.getByRole('combobox'), 'Too small');
    await fireEvent.click(submit[submit.length - 1] as HTMLElement);
    await waitFor(() =>
      expect(calls).toEqual([{ name: 'move_stage', body: { p_enrollment_id: 'e1', p_stage_key: 'disqualified', p_reason: 'Too small' } }]),
    );
  });

  it('shows the error message when the RPC is refused', async () => {
    const { crm } = await mockCrm('member', () => ({ status: 400, body: { code: '22023', message: 'no_recipient', details: '', hint: null } }));
    const { emitted } = render(ActionButton, {
      props: { action: 'draft_message', args: { p_enrollment_id: 'e1' } },
      slots: { default: 'Draft' },
      ...global(crm),
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Draft' }));
    expect((await screen.findByRole('alert')).textContent).toBe('This lead has no contact with an email address.');
    expect(emitted('failed')).toHaveLength(1);
  });

  it('is hidden from roles that may not call it, or disabled if asked', async () => {
    const { crm } = await mockCrm('member');
    render(ActionButton, { props: { action: 'rotate_ingest_key', args: {} }, slots: { default: 'New form key' }, ...global(crm) });
    expect(screen.queryByRole('button', { name: 'New form key' })).toBeNull();
    render(ActionButton, { props: { action: 'rotate_ingest_key', args: {}, whenNotAllowed: 'disable' }, slots: { default: 'New form key' }, ...global(crm) });
    expect((screen.getByRole('button', { name: 'New form key' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('is shown to an owner for owner-only RPCs', async () => {
    const { crm } = await mockCrm('owner');
    render(ActionButton, { props: { action: 'rotate_ingest_key', args: {} }, slots: { default: 'New form key' }, ...global(crm) });
    expect(screen.getByRole('button', { name: 'New form key' })).toBeTruthy();
  });
});
