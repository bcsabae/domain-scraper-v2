import { fireEvent, render, screen, waitFor, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import type { Json } from '@crm/core';
import { scrapeProfileConfigSchema } from '@crm/core';
import { ConditionBuilder, JsonEditor, OutcomeReasonsEditor, ScrapeProfileEditor, SequenceEditor, SuppressionList } from '../../src';
import { editorText, ids, renderWith, typeInto } from './fixtures';

const STEP_GRID = 'grid-cols-[4rem_10rem_13rem_minmax(0,1fr)_auto]';
const CONDITION_GRID = 'grid-cols-[minmax(0,35fr)_minmax(0,20fr)_minmax(0,35fr)_auto]';

describe('condition rows', () => {
  const renderBuilder = (condition: Json) =>
    render(ConditionBuilder, {
      props: { modelValue: condition, label: 'Condition', fields: [{ key: 'crawl_status', label: 'Crawl status', type: 'text' }] },
    });

  it('lay out field, test, value and controls in fixed proportions', () => {
    renderBuilder({ field: 'crawl_status', op: 'eq', value: 'done' });
    const row = screen.getByRole('group', { name: 'Condition: test 1 row' });
    expect(row.className).toContain(CONDITION_GRID);
    const cells = [...row.children];
    expect(cells).toHaveLength(4);
    expect(cells[0]?.getAttribute('aria-label')).toBe('Condition: field 1');
    expect(cells[1]?.getAttribute('aria-label')).toBe('Condition: test 1');
    expect(cells[2]?.getAttribute('aria-label')).toBe('Condition: value 1');
    expect(within(cells[3] as HTMLElement).getByRole('button', { name: 'Remove test 1' })).toBeTruthy();
  });

  it('keep the value input usable for a new test', async () => {
    renderBuilder({});
    await fireEvent.click(screen.getByRole('button', { name: 'Add test' }));
    const value = screen.getByLabelText('Condition: value 1') as HTMLInputElement;
    expect(value.disabled).toBe(false);
    expect(value.className).toContain('w-full');
    expect(value.placeholder).toBe('Value');
    await fireEvent.update(value, 'done');
    expect(value.value).toBe('done');
  });

  it('say when a test needs no value', async () => {
    renderBuilder({ field: 'crawl_status', op: 'exists' });
    expect(screen.getByRole('group', { name: 'Condition: test 1 row' }).textContent).toContain('No value needed.');
  });
});

describe('sequence steps', () => {
  it('form a labelled grid with a readable first-step timing and a labelled template select', async () => {
    await renderWith(SequenceEditor, { props: { campaignId: ids.campaign } });
    const step = await screen.findByRole('listitem', { name: 'Step 1' });
    expect(within(step).getByText('First, drafted by hand')).toBeTruthy();
    const template = within(step).getByLabelText('Template of step 1') as HTMLSelectElement;
    expect(template.value).toBe('first-touch');
    expect(template.className).toContain('w-full');
    expect(within(step).getByLabelText('Channel of step 1')).toBeTruthy();
    const header = step.closest('ol')?.previousElementSibling as HTMLElement;
    expect([...header.children].map((cell) => cell.textContent)).toEqual(['Step', 'Channel', 'Timing', 'Template', '']);
    expect(header.className).toContain(STEP_GRID);
    expect((step.firstElementChild as HTMLElement).className).toContain(STEP_GRID);
  });
});

describe('outcome reasons keys', () => {
  it('show stage labels and hide stage keys until Advanced is on', async () => {
    await renderWith(OutcomeReasonsEditor, { props: { campaignId: ids.campaign } });
    const remove = await screen.findByRole('button', { name: 'Remove reasons for Dead' });
    const card = remove.parentElement as HTMLElement;
    expect(card.textContent).toContain('Dead');
    expect(card.textContent).not.toContain('(dead)');
    await fireEvent.click(screen.getByLabelText('Advanced: show stage keys'));
    expect(card.textContent).toContain('(dead)');
  });

  it('do not repeat the section intro', async () => {
    await renderWith(OutcomeReasonsEditor, { props: { campaignId: ids.campaign } });
    await screen.findByRole('button', { name: 'Remove reasons for Dead' });
    expect(screen.queryByText(/What people are asked/)).toBeNull();
  });
});

describe('do-not-contact button', () => {
  it('stays disabled while the value is empty or invalid', async () => {
    await renderWith(SuppressionList);
    const add = screen.getByRole('button', { name: 'Add to do-not-contact' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    await fireEvent.update(screen.getByLabelText('Value'), 'anna');
    expect(add.disabled).toBe(true);
    expect(screen.getByText('Enter an email address such as name@example.com.')).toBeTruthy();
    await fireEvent.update(screen.getByLabelText('Value'), 'anna@shop.example');
    expect(add.disabled).toBe(false);
    await fireEvent.update(screen.getByLabelText('Kind'), 'phone');
    expect(add.disabled).toBe(true);
  });
});

describe('JSON editor', () => {
  it('says what was expected and where', async () => {
    render(JsonEditor, { props: { modelValue: {}, schema: scrapeProfileConfigSchema, label: 'Configuration' } });
    typeInto('Configuration', '{\n  "crawl": {\n    max_pages: 5\n  }\n}');
    await waitFor(() => expect(screen.getByLabelText('Problems in Configuration').textContent).toBe("Expected a property name or '}' at line 3, column 5."));
  });
});

describe('scrape profile defaults', () => {
  it('show what a new profile builds on, and the available keys', async () => {
    await renderWith(ScrapeProfileEditor);
    const defaults = (await screen.findByText('Defaults this profile builds on')).closest('details') as HTMLDetailsElement;
    expect(defaults.open).toBe(true);
    expect(within(defaults).getByText(/workspace default profile on top/)).toBeTruthy();
    await waitFor(() => expect(editorText('Default configuration')).toContain('"max_pages": 30'));
    expect(editorText('Default configuration')).toContain('"fetch_strategy": "auto"');
    expect(screen.getByLabelText('Default configuration').getAttribute('contenteditable')).toBe('false');
    const keys = within(defaults).getByLabelText('Available keys');
    expect(keys.textContent).toContain('crawl');
    expect(keys.textContent).toContain('max_pages, request_timeout');
    expect(keys.textContent).toContain('excluded_domains, generic_prefixes');
  });

  it('builds the default profile only on the built-in defaults, folded away', async () => {
    await renderWith(ScrapeProfileEditor);
    await fireEvent.update(await screen.findByLabelText('Scrape profile'), ids.profile);
    const defaults = (await screen.findByText('Defaults this profile builds on')).closest('details') as HTMLDetailsElement;
    await waitFor(() => expect(defaults.open).toBe(false));
    expect(within(defaults).getByText(/^The built-in defaults\./)).toBeTruthy();
    expect(editorText('Default configuration')).toContain('"max_pages": 100');
  });
});
