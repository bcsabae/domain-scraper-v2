import { fireEvent, render, screen, waitFor } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { OutcomeActions, StageBadge, StagePicker, StageTabs } from '../../src';
import { stageTone } from '../../src/leads/stageTone';
import { mockCrm } from '../mockCrm';
import { boardHandler, CAMPAIGN_ID, STAGES } from './fixtures';

const outcomes = [
  { stageKey: 'qualified', label: 'Qualify', variant: 'primary' as const },
  { stageKey: 'disqualified', label: 'Disqualify', variant: 'danger' as const, reason: { title: 'Why not?', required: true, choices: ['Too small', 'Wrong niche'] } },
  { stageKey: 'alternative', label: 'Alternative services', reason: { label: 'What they need instead' } },
];

describe('stageTone', () => {
  it.each([
    ['won', false, 'success'],
    ['lost', false, 'danger'],
    ['lost', true, 'neutral'],
    ['open', true, 'info'],
    ['open', false, 'warning'],
  ] as const)('%s, automatic %s reads as %s', (kind, automatic, tone) => {
    expect(stageTone(kind, automatic)).toBe(tone);
  });
});

describe('StageBadge', () => {
  it('shows the label and marks automatic stages', () => {
    render(StageBadge, { props: { label: 'Strong', kind: 'open', automatic: true } });
    expect(screen.getByText('Strong')).toBeTruthy();
    expect(screen.getByLabelText('Sorted by the rules')).toBeTruthy();
  });

  it('has no rules mark on a manual stage', () => {
    render(StageBadge, { props: { label: 'Qualified', kind: 'open' } });
    expect(screen.queryByLabelText('Sorted by the rules')).toBeNull();
  });
});

describe('StageTabs', () => {
  it('shows each stage with its count and a total, and selects one', async () => {
    const triage = STAGES.filter((s) => s.isStart || s.is_automatic);
    const { emitted } = render(StageTabs, { props: { stages: triage, counts: { new: 1, strong: 2, dead: 1, qualified: 9 }, modelValue: null } });
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['All 4', 'New 1', 'Strong 2', 'Needs check 0', 'Dead 1']);
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true');
    await fireEvent.click(screen.getByRole('tab', { name: /Strong/ }));
    expect(emitted('update:modelValue')).toEqual([['strong']]);
  });
});

describe('StagePicker', () => {
  it('moves the lead to the chosen stage', async () => {
    const { crm, calls } = await mockCrm('member', () => undefined, boardHandler({}));
    const { emitted } = render(StagePicker, { props: { campaignId: CAMPAIGN_ID, enrollmentId: 'e1', stages: STAGES, currentKey: 'strong' }, global: { plugins: [crm] } });
    await fireEvent.update(screen.getByRole('combobox', { name: 'Move to stage' }), 'qualified');
    await waitFor(() => expect(calls).toEqual([{ name: 'move_stage', body: { p_enrollment_id: 'e1', p_stage_key: 'qualified' } }]));
    await waitFor(() => expect(emitted('moved')).toEqual([['qualified']]));
  });

  it('shows the error when the move is refused', async () => {
    const { crm } = await mockCrm('member', () => ({ status: 400, body: { code: '22023', message: 'stage_not_found', details: '', hint: null } }), boardHandler({}));
    render(StagePicker, { props: { campaignId: CAMPAIGN_ID, enrollmentId: 'e1', stages: STAGES, currentKey: 'strong' }, global: { plugins: [crm] } });
    await fireEvent.update(screen.getByRole('combobox', { name: 'Move to stage' }), 'dead');
    expect((await screen.findByRole('alert')).textContent).toBe('This stage does not exist in the pipeline.');
  });
});

describe('OutcomeActions', () => {
  it('qualifies without a reason', async () => {
    const { crm, calls } = await mockCrm('member', () => undefined, boardHandler({}));
    const { emitted } = render(OutcomeActions, { props: { campaignId: CAMPAIGN_ID, enrollmentId: 'e1', outcomes }, global: { plugins: [crm] } });
    await fireEvent.click(screen.getByRole('button', { name: 'Qualify' }));
    await waitFor(() => expect(calls).toEqual([{ name: 'move_stage', body: { p_enrollment_id: 'e1', p_stage_key: 'qualified' } }]));
    await waitFor(() => expect(emitted('done')).toEqual([['qualified']]));
  });

  it('disqualifies with a required reason from the given choices', async () => {
    const { crm, calls } = await mockCrm('member', () => undefined, boardHandler({}));
    render(OutcomeActions, { props: { campaignId: CAMPAIGN_ID, enrollmentId: 'e1', outcomes }, global: { plugins: [crm] } });
    await fireEvent.click(screen.getByRole('button', { name: 'Disqualify' }));
    expect(await screen.findByText('Why not?')).toBeTruthy();
    const submit = screen.getAllByRole('button', { name: 'Disqualify' }).at(-1) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    await fireEvent.update(screen.getByRole('combobox'), 'Wrong niche');
    await fireEvent.click(submit);
    await waitFor(() =>
      expect(calls).toEqual([{ name: 'move_stage', body: { p_enrollment_id: 'e1', p_stage_key: 'disqualified', p_reason: 'Wrong niche' } }]),
    );
  });

  it('sends an optional free-text reason for the alternative outcome', async () => {
    const { crm, calls } = await mockCrm('member', () => undefined, boardHandler({}));
    render(OutcomeActions, { props: { campaignId: CAMPAIGN_ID, enrollmentId: 'e1', outcomes }, global: { plugins: [crm] } });
    await fireEvent.click(screen.getByRole('button', { name: 'Alternative services' }));
    await fireEvent.update(await screen.findByRole('textbox', { name: 'What they need instead' }), 'Wants a new website');
    await fireEvent.click(screen.getAllByRole('button', { name: 'Alternative services' }).at(-1) as HTMLElement);
    await waitFor(() =>
      expect(calls).toEqual([{ name: 'move_stage', body: { p_enrollment_id: 'e1', p_stage_key: 'alternative', p_reason: 'Wants a new website' } }]),
    );
  });

  it('disables the outcome the lead is already in', async () => {
    const { crm } = await mockCrm('member', () => undefined, boardHandler({}));
    render(OutcomeActions, { props: { campaignId: CAMPAIGN_ID, enrollmentId: 'e1', outcomes, currentStageKey: 'qualified' }, global: { plugins: [crm] } });
    expect((screen.getByRole('button', { name: 'Qualify' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Disqualify' }) as HTMLButtonElement).disabled).toBe(false);
  });
});
