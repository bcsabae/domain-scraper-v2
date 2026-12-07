import { fireEvent, screen, waitFor } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { EnricherEditor, ScrapeProfileEditor, SignalEditor, StagesEditor, TemplateEditor } from '../../src';
import { nameClash } from '../../src/settings/nameClash';
import { ids, renderWith } from './fixtures';

const named = {
  signals: [{ id: ids.signal, name: 'has_chat', field_key: 'has_chat', kind: 'contains', value: 'x', target: 'html', fails_run: false, enabled: true }],
  enrichers: [{ id: ids.enricher, kind: 'maps', name: 'Maps', trigger: 'manual', enabled: true, writes: [], condition: null, refresh_after: null, config: { provider: 'serpapi_maps' } }],
};

async function expectBlocked(fieldLabel: string, value: string, message: string, saveLabel: string) {
  await fireEvent.update(await screen.findByLabelText(fieldLabel), value);
  await waitFor(() => expect(screen.getByText(message)).toBeTruthy());
  expect((screen.getByRole('button', { name: saveLabel }) as HTMLButtonElement).disabled).toBe(true);
}

describe('a new record may not take the name of an existing one', () => {
  it('names the clash for new and renamed records', () => {
    const records = [{ id: 'a', name: 'default' }];
    expect(nameClash(records, ' default ', null, 'profile')).toBe('A profile called "default" already exists. Pick it above to edit it.');
    expect(nameClash(records, 'default', 'b', 'profile')).toBe('Another profile is already called "default".');
    expect(nameClash(records, 'default', 'a', 'profile')).toBeNull();
    expect(nameClash(records, 'other', null, 'profile')).toBeNull();
  });

  it('scrape profiles', async () => {
    await renderWith(ScrapeProfileEditor);
    await expectBlocked('Name', 'default ', 'A profile called "default" already exists. Pick it above to edit it.', 'Create profile');
  });

  it('signals', async () => {
    await renderWith(SignalEditor, { views: named });
    await expectBlocked('Name', 'has_chat', 'A signal called "has_chat" already exists. Pick it above to edit it.', 'Create signal');
  });

  it('enrichers', async () => {
    await renderWith(EnricherEditor, { views: named });
    await expectBlocked('Name', 'Maps', 'An enricher called "Maps" already exists. Pick it above to edit it.', 'Create enricher');
  });

  it('pipelines', async () => {
    await renderWith(StagesEditor);
    await waitFor(() => expect(screen.getByRole('option', { name: 'Sales (sales)' })).toBeTruthy());
    await expectBlocked('Name', 'Sales', 'A pipeline called "Sales" already exists. Pick it above to edit it.', 'Create pipeline');
  });

  it('template keys', async () => {
    await renderWith(TemplateEditor);
    await expectBlocked('Key', 'first-touch', 'A template called "first-touch" already exists. Pick it above to edit it.', 'Save as new version');
  });
});
