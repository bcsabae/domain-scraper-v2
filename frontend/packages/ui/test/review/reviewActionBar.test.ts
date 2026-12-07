import { fireEvent, render, screen, waitFor, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { defineComponent, h } from 'vue';
import { useReviewSession } from '@crm/vue';
import { NoticeHost, ReviewActionBar } from '../../src';
import { mockCrm, type RpcHandler } from '../mockCrm';
import { CAMPAIGN_ID } from '../leads/fixtures';
import { removeMoved, sessionApi, sessionLead, withCrm, type Rows } from './fixtures';

async function mountBar(rows: Rows, options: { readonly requiresContact?: readonly string[]; readonly rpc?: RpcHandler } = {}) {
  const { crm, calls } = await mockCrm('member', options.rpc ?? removeMoved(rows), sessionApi(rows));
  let session!: ReturnType<typeof useReviewSession>;
  const Host = defineComponent({
    setup() {
      session = useReviewSession({
        campaignId: CAMPAIGN_ID,
        outcomes: { qualify: 'qualified', disqualify: 'disqualified', alternative: 'strong' },
        requiresContact: options.requiresContact ?? [],
        unsaved: { hasChanges: () => false, save: async () => true, discard: () => undefined },
      });
      return () => h('div', [h(ReviewActionBar, { session }), h(NoticeHost)]);
    },
  });
  render(Host, withCrm(crm));
  await waitFor(() => expect(session.lead.value?.id).toBe('a'));
  return { session, calls };
}

const bar = () => screen.getByRole('group', { name: 'Review actions' });

describe('ReviewActionBar', () => {
  it('truncates a long name with a tooltip, shows the stage as a chip and mutes the outcome of the current stage', async () => {
    const long = 'A Very Long Company Name For Testing Truncation In Tables Incorporated';
    await mountBar({ current: [sessionLead('a', { company_name: long })] });
    const name = within(bar()).getByText(long);
    expect(name.className).toContain('truncate');
    expect(name.getAttribute('title')).toBe(long);
    expect(within(bar()).getByTestId('stage-chip').textContent).toBe('Strong');
    const current = within(bar()).getByRole('button', { name: 'Alternative services (A)' });
    expect(current.dataset.current).toBe('true');
    expect(current.className).toContain('opacity-60');
    expect(within(bar()).getByRole('button', { name: 'Qualify (Q)' }).dataset.current).toBeUndefined();
  });

  it('names the lead and the stage after an outcome, and Undo moves it back without moving the cursor', async () => {
    const rows = { current: [sessionLead('a', { stage_key: 'needs_check', stage_label: 'Needs check', outcome_reason: 'No tax number' }), sessionLead('b')] };
    const { session, calls } = await mountBar(rows);
    await fireEvent.click(within(bar()).getByRole('button', { name: 'Qualify (Q)' }));
    const notice = (await screen.findByText('A moved to Qualified.')).closest('[role="status"]') as HTMLElement;
    await waitFor(() => expect(session.lead.value?.id).toBe('b'));
    await fireEvent.click(within(notice).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(calls.at(-1)).toEqual({ name: 'move_stage', body: { p_enrollment_id: 'a', p_stage_key: 'needs_check', p_reason: 'No tax number' } }));
    expect(await screen.findByText('A is back in Needs check.')).toBeTruthy();
    expect(session.lead.value?.id).toBe('b');
  });

  it('says when the undo failed', async () => {
    const rows = { current: [sessionLead('a'), sessionLead('b')] };
    const moveBack = (call: Parameters<RpcHandler>[0]) =>
      call.body.p_stage_key === 'strong' ? { status: 400, body: { code: '42501', message: 'forbidden', details: '' } } : removeMoved(rows)(call);
    await mountBar(rows, { rpc: moveBack });
    await fireEvent.click(within(bar()).getByRole('button', { name: 'Qualify (Q)' }));
    await fireEvent.click(within((await screen.findByText('A moved to Qualified.')).closest('[role="status"]') as HTMLElement).getByRole('button', { name: 'Undo' }));
    expect((await screen.findByText('A could not be moved back to Strong.')).closest('[role="alert"]')).toBeTruthy();
  });

  it('blocks Qualify without a picked contact and says what to do', async () => {
    const { calls } = await mountBar({ current: [sessionLead('a', { contact_id: null }), sessionLead('b')] }, { requiresContact: ['qualified'] });
    await fireEvent.click(within(bar()).getByRole('button', { name: 'Qualify (Q)' }));
    expect((await within(bar()).findByRole('alert')).textContent?.trim()).toBe('Pick a contact for A before moving it to Qualified.');
    expect(calls).toEqual([]);
  });
});
