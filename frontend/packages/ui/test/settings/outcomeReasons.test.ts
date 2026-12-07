import { fireEvent, screen, waitFor } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { outcomeReasonsValue, readOutcomeReasons } from '../../../vue/src/settings/outcomeReasons';
import { OutcomeReasonsEditor } from '../../src';
import { ids, renderWith, views } from './fixtures';

const stages = {
  stages: [
    ...(views.stages ?? []),
    { id: 'stage-disqualified', pipeline_id: ids.outreach, key: 'disqualified', label: 'Disqualified', position: 5, kind: 'lost', is_automatic: false },
  ],
};
const input = (name: string) => screen.getByLabelText(name) as HTMLInputElement | HTMLTextAreaElement;
const loaded = () => waitFor(() => expect(input('Question for Dead (optional)').value).toBe('Why dead?'));

describe('outcome reasons', () => {
  it('reads and writes the documented shape, dropping empty parts', () => {
    const view = { outcome_reasons: { dead: { title: 'Why?', required: true, choices: ['A', 'B'] }, broken: 'x' } };
    expect(readOutcomeReasons(view)).toEqual([{ stage_key: 'dead', title: 'Why?', label: '', required: true, choices: 'A\nB' }]);
    expect(outcomeReasonsValue([{ stage_key: 'dead', title: ' ', label: 'Reason', required: false, choices: ' A \n\nA\nB ' }])).toEqual({
      dead: { label: 'Reason', choices: ['A', 'B'] },
    });
  });
});

describe('OutcomeReasonsEditor', () => {
  it('suggests outcome stages first and saves into the freshly read view, keeping its presets', async () => {
    const { calls } = await renderWith(OutcomeReasonsEditor, { props: { campaignId: ids.campaign }, views: stages });
    await loaded();
    await waitFor(() => expect(screen.getAllByRole('option').map((o) => o.textContent)[1]).toBe('Disqualified (lost)'));
    await fireEvent.update(screen.getByLabelText('Stage to ask a reason for'), 'disqualified');
    await fireEvent.click(screen.getByRole('button', { name: 'Ask for a reason' }));
    await fireEvent.update(input('Question for Disqualified (optional)'), 'Why disqualify?');
    await fireEvent.update(input('Choices for Disqualified (optional)'), 'Too small\nNo shop');
    await fireEvent.click(screen.getByLabelText('A reason is required for Disqualified'));
    await fireEvent.click(screen.getByRole('button', { name: 'Save reasons' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({
      name: 'update_campaign',
      body: {
        p_id: ids.campaign,
        p_values: {
          view: {
            presets: [{ name: 'Mine', columns: ['company_name'] }],
            outcome_reasons: {
              dead: { title: 'Why dead?', choices: ['Parked domain'] },
              disqualified: { title: 'Why disqualify?', required: true, choices: ['Too small', 'No shop'] },
            },
          },
        },
      },
    });
  });

  it('removes a stage from the reasons', async () => {
    const { calls } = await renderWith(OutcomeReasonsEditor, { props: { campaignId: ids.campaign } });
    await loaded();
    await fireEvent.click(screen.getByRole('button', { name: 'Remove reasons for Dead' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Save reasons' }));
    await waitFor(() => expect(calls[0]?.body).toEqual({ p_id: ids.campaign, p_values: { view: { presets: [{ name: 'Mine', columns: ['company_name'] }], outcome_reasons: {} } } }));
  });

  it('never writes when the fresh read finds no campaign', async () => {
    const campaigns = [...(views.campaigns ?? [])];
    const { calls } = await renderWith(OutcomeReasonsEditor, { props: { campaignId: ids.campaign }, views: { campaigns } });
    await loaded();
    campaigns.length = 0;
    await fireEvent.update(input('Question for Dead (optional)'), 'Changed');
    await fireEvent.click(screen.getByRole('button', { name: 'Save reasons' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it('cannot be saved by a role without client rights', async () => {
    await renderWith(OutcomeReasonsEditor, { role: 'worker', props: { campaignId: ids.campaign } });
    expect(screen.queryByRole('button', { name: 'Save reasons' })).toBeNull();
  });
});
