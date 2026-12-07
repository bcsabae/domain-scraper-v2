import { fireEvent, render, screen, waitFor, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { OutcomeActions, StagePicker } from '../../src';
import { mockCrm } from '../mockCrm';
import { boardHandler, CAMPAIGN_ID, STAGES } from './fixtures';

const reasons = { outcome_reasons: { disqualified: { title: 'Why not this lead?', required: true, choices: ['Too small'] } } };

async function withCampaignReasons() {
  const handler = boardHandler({ view: reasons });
  return mockCrm('member', () => undefined, handler);
}

describe('one outcome flow', () => {
  it('StagePicker asks the reason the campaign configures, then moves with it', async () => {
    const { crm, calls } = await withCampaignReasons();
    const { emitted } = render(StagePicker, { props: { campaignId: CAMPAIGN_ID, enrollmentId: 'e1', stages: STAGES, currentKey: 'strong' }, global: { plugins: [crm] } });
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Move to stage' })).toBeTruthy());
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fireEvent.update(screen.getByRole('combobox', { name: 'Move to stage' }), 'disqualified');
    await fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Why not this lead?')).toBeTruthy();
    expect(calls).toEqual([]);
    await fireEvent.update(within(dialog).getByRole('combobox'), 'Too small');
    await fireEvent.click(within(dialog).getByRole('button', { name: 'Disqualified' }));
    await waitFor(() => expect(calls).toEqual([{ name: 'move_stage', body: { p_enrollment_id: 'e1', p_stage_key: 'disqualified', p_reason: 'Too small' } }]));
    await waitFor(() => expect(emitted('moved')).toEqual([['disqualified']]));
  });

  it('StagePicker moves nothing when the reason is cancelled', async () => {
    const { crm, calls } = await withCampaignReasons();
    const { emitted } = render(StagePicker, { props: { campaignId: CAMPAIGN_ID, enrollmentId: 'e1', stages: STAGES, currentKey: 'strong' }, global: { plugins: [crm] } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fireEvent.update(screen.getByRole('combobox', { name: 'Move to stage' }), 'disqualified');
    await fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    const dialog = await screen.findByRole('dialog');
    await fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls).toEqual([]);
    expect(emitted('moved')).toBeUndefined();
    expect((screen.getByRole('combobox', { name: 'Move to stage' }) as HTMLSelectElement).value).toBe('strong');
  });

  it('OutcomeActions uses the campaign reason when the outcome brings none, and an outcome reason overrides it', async () => {
    const { crm, calls } = await withCampaignReasons();
    const outcomes = [
      { stageKey: 'disqualified', label: 'Disqualify' },
      { stageKey: 'qualified', label: 'Qualify', reason: { title: 'Why qualify?' } },
    ];
    render(OutcomeActions, { props: { campaignId: CAMPAIGN_ID, enrollmentId: 'e1', outcomes }, global: { plugins: [crm] } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fireEvent.click(screen.getByRole('button', { name: 'Disqualify' }));
    expect(await screen.findByText('Why not this lead?')).toBeTruthy();
    await fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await fireEvent.click(screen.getByRole('button', { name: 'Qualify' }));
    expect(await screen.findByText('Why qualify?')).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it('keeps the reason dialog open with the error when the move is refused', async () => {
    const handler = boardHandler({ view: reasons });
    const { crm } = await mockCrm('member', () => ({ status: 400, body: { code: '22023', message: 'stage_not_found', details: '', hint: null } }), handler);
    render(OutcomeActions, { props: { campaignId: CAMPAIGN_ID, enrollmentId: 'e1', outcomes: [{ stageKey: 'disqualified', label: 'Disqualify' }] }, global: { plugins: [crm] } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fireEvent.click(screen.getByRole('button', { name: 'Disqualify' }));
    const dialog = await screen.findByRole('dialog');
    await fireEvent.update(within(dialog).getByRole('combobox'), 'Too small');
    await fireEvent.click(within(dialog).getByRole('button', { name: 'Disqualify' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe('This stage does not exist in the pipeline.');
  });
});
