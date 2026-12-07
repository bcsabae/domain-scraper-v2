import { fireEvent, screen, waitFor } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { RulesEditor } from '../../src';
import { ids, refuse, renderWith, typeInto } from './fixtures';

const input = (name: string) => screen.getByLabelText(name) as HTMLInputElement | HTMLSelectElement;
const loaded = () => waitFor(() => expect(input('Stage of rule 2').value).toBe('strong'));

describe('RulesEditor', () => {
  it('shows simple conditions in the form and nested ones in JSON', async () => {
    await renderWith(RulesEditor, { props: { campaignId: ids.campaign } });
    await loaded();
    expect(input('Stage of rule 1').value).toBe('dead');
    expect(input('Outcome reason of rule 1 (optional)').value).toBe('no pages');
    expect(input('Condition of rule 1: field 1').value).toBe('crawl_status');
    expect(input('Condition of rule 1: value 1').value).toBe('failed, empty');
    expect(screen.getByText('This condition uses nesting the form cannot show, so it stays in JSON.')).toBeTruthy();
    expect(screen.getByLabelText('Condition of rule 2').classList.contains('cm-content')).toBe(true);
  });

  it('builds a rule with the form and saves all rules in order', async () => {
    const { calls } = await renderWith(RulesEditor, { props: { campaignId: ids.campaign } });
    await loaded();
    await fireEvent.click(screen.getByRole('button', { name: 'Add rule' }));
    await fireEvent.update(input('Stage of rule 3'), 'contacted');
    await fireEvent.click(screen.getAllByRole('button', { name: 'Add test' })[1] as HTMLElement);
    await fireEvent.update(input('Condition of rule 3: field 1'), 'revenue');
    await fireEvent.update(input('Condition of rule 3: test 1'), 'gte');
    await fireEvent.update(input('Condition of rule 3: value 1'), '1000');
    await fireEvent.click(screen.getByRole('button', { name: 'Move rule 3 up' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Save rules' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({
      name: 'save_qualification_rules',
      body: {
        p_campaign_id: ids.campaign,
        p_rules: [
          { condition: { field: 'crawl_status', op: 'in', value: ['failed', 'empty'] }, stage_key: 'dead', outcome_reason: 'no pages' },
          { condition: { field: 'revenue', op: 'gte', value: 1000 }, stage_key: 'contacted' },
          { condition: { all: [{ field: 'crawl_status', op: 'eq', value: 'done' }, { any: [{ field: 'engine', op: 'exists' }] }] }, stage_key: 'strong' },
        ],
      },
    });
  });

  it('blocks saving while a test or the JSON has a problem', async () => {
    await renderWith(RulesEditor, { props: { campaignId: ids.campaign } });
    await loaded();
    const save = screen.getByRole('button', { name: 'Save rules' }) as HTMLButtonElement;
    await fireEvent.update(input('Condition of rule 1: value 1'), ' ');
    expect(screen.getByText('Enter at least one value, separated by commas.')).toBeTruthy();
    expect(save.disabled).toBe(true);
    await fireEvent.update(input('Condition of rule 1: value 1'), 'failed');
    expect(save.disabled).toBe(false);
    typeInto('Condition of rule 2', '{"all": [{"field": "a", "op": "like"}]}');
    await waitFor(() => expect(screen.getByLabelText('Problems in Condition of rule 2').textContent).toContain('all.0.op: Use one of'));
    expect(save.disabled).toBe(true);
  });

  it('shows the server refusal', async () => {
    await renderWith(RulesEditor, { props: { campaignId: ids.campaign }, handler: refuse('invalid_condition', '{"op": "like"}') });
    await loaded();
    await fireEvent.update(input('Outcome reason of rule 1 (optional)'), 'blocked');
    await fireEvent.click(screen.getByRole('button', { name: 'Save rules' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The condition is not valid.');
  });
});
