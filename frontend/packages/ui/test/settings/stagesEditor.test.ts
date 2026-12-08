import { fireEvent, screen, waitFor } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { StagesEditor } from '../../src';
import { ids, refuse, renderWith } from './fixtures';

const input = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const loaded = () => waitFor(() => expect(input('Label of stage 5').value).toBe('Dead'));

describe('StagesEditor', () => {
  it('offers no pipeline picker when the pipeline is fixed', async () => {
    await renderWith(StagesEditor, { props: { pipelineId: ids.outreach, fixed: true } });
    await loaded();
    expect(screen.queryByRole('combobox', { name: 'Pipeline' })).toBeNull();
    expect(screen.queryByText('New pipeline…')).toBeNull();
  });

  it('hides stage keys until Advanced is on, and then shows saved keys locked', async () => {
    await renderWith(StagesEditor, { props: { pipelineId: ids.outreach } });
    await loaded();
    expect(screen.queryByLabelText('Key of stage 1')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Key' })).toBeNull();
    await fireEvent.click(screen.getByLabelText('Advanced: show stage keys'));
    expect(input('Key of stage 1').value).toBe('new');
    expect(input('Key of stage 1').disabled).toBe(true);
    expect((screen.getByLabelText('Stage 2 is automatic') as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText('Start stage')).toBeTruthy();
  });

  it('adds, reorders and removes stages and saves the full ordered list', async () => {
    const { calls } = await renderWith(StagesEditor, { props: { pipelineId: ids.outreach }, handler: () => ({ status: 200, body: ids.outreach }) });
    await loaded();
    await fireEvent.click(screen.getByRole('button', { name: 'Add stage' }));
    await fireEvent.update(input('Key of stage 6'), 'meeting');
    await fireEvent.update(input('Label of stage 6'), 'Meeting');
    await fireEvent.click(screen.getByRole('button', { name: 'Move stage Meeting up' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Remove stage Replied' }));
    expect(screen.getByText(/Saving removes: replied/)).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Save stages' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({
      name: 'save_pipeline',
      body: {
        p_values: {
          id: ids.outreach,
          name: 'Outreach',
          stages: [
            { key: 'new', label: 'New', kind: 'open', is_automatic: false },
            { key: 'strong', label: 'Strong', kind: 'open', is_automatic: true },
            { key: 'contacted', label: 'Contacted', kind: 'open', is_automatic: false },
            { key: 'meeting', label: 'Meeting', kind: 'open', is_automatic: false },
            { key: 'dead', label: 'Dead', kind: 'lost', is_automatic: true },
          ],
        },
      },
    });
  });

  it('keeps the key editable for a new stage while Advanced is off', async () => {
    await renderWith(StagesEditor, { props: { pipelineId: ids.outreach } });
    await loaded();
    await fireEvent.click(screen.getByRole('button', { name: 'Add stage' }));
    expect(screen.getByRole('columnheader', { name: 'Key' })).toBeTruthy();
    expect(screen.queryByLabelText('Key of stage 1')).toBeNull();
    expect(input('Key of stage 6').disabled).toBe(false);
  });

  it('warns about campaigns whose settings name a removed stage', async () => {
    await renderWith(StagesEditor, { props: { pipelineId: ids.outreach } });
    await loaded();
    await fireEvent.click(screen.getByRole('button', { name: 'Remove stage Contacted' }));
    expect(await screen.findByText(/stop doing so: Spring outreach/)).toBeTruthy();
  });

  it('blocks invalid and duplicate keys', async () => {
    const { calls } = await renderWith(StagesEditor, { props: { pipelineId: ids.outreach } });
    await loaded();
    await fireEvent.click(screen.getByRole('button', { name: 'Add stage' }));
    await fireEvent.update(input('Key of stage 6'), 'Needs-Check');
    expect(screen.getByText('Lowercase letters, digits and _, starting with a letter.')).toBeTruthy();
    await fireEvent.update(input('Key of stage 6'), 'strong');
    expect(screen.getByText('This key is used twice.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save stages' }) as HTMLButtonElement).disabled).toBe(true);
    expect(calls).toEqual([]);
  });

  it('explains a refused removal of a stage that is still in use', async () => {
    await renderWith(StagesEditor, { props: { pipelineId: ids.outreach }, handler: refuse('stage_in_use') });
    await loaded();
    await fireEvent.click(screen.getByRole('button', { name: 'Remove stage Dead' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Save stages' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('This stage still has leads or deals. Move them first.');
    expect(alert.textContent).toContain('Still in use among: dead.');
  });

  it('creates a new pipeline with its name and kind', async () => {
    const { calls } = await renderWith(StagesEditor, { handler: () => ({ status: 200, body: 'new-id' }) });
    expect((screen.getByRole('button', { name: 'Create pipeline' }) as HTMLButtonElement).disabled).toBe(true);
    await fireEvent.update(input('Name'), 'Partners');
    await fireEvent.update(screen.getByLabelText('Kind'), 'sales');
    await fireEvent.click(screen.getByRole('button', { name: 'Add stage' }));
    await fireEvent.update(input('Key of stage 1'), 'proposal');
    expect(screen.getByText('A sales pipeline needs a won and a lost stage to close deals.')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Create pipeline' }));
    await waitFor(() =>
      expect(calls).toEqual([
        { name: 'save_pipeline', body: { p_values: { kind: 'sales', name: 'Partners', stages: [{ key: 'proposal', label: 'proposal', kind: 'open', is_automatic: false }] } } },
      ]),
    );
  });
});
