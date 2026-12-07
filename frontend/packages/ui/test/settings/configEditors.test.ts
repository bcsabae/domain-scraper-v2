import { fireEvent, screen, waitFor } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { enricherToDraft, enricherValues } from '../../../vue/src/settings/enricherDraft';
import { workspaceSettingsChange } from '../../../vue/src/settings/workspaceSettingsDraft';
import { EnricherEditor, ScrapeProfileEditor, SignalEditor, WebhookEditor, WorkspaceSettingsEditor } from '../../src';
import { editorText, ids, refuse, renderWith, typeInto } from './fixtures';

const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const problemsOf = (label: string) => screen.getByLabelText(`Problems in ${label}`).textContent;

const configViews = {
  signals: [{ id: ids.signal, name: 'has_chat', field_key: 'has_chat', kind: 'contains_any', value: ['tawk.to'], target: 'html', fails_run: false, enabled: true }],
  webhooks: [{ id: ids.webhook, event: 'deal.closed', url: 'https://hooks.example.com/won', filter: { field: 'won', op: 'eq', value: true }, options: {}, has_secret: true }],
  enrichers: [
    {
      id: ids.enricher,
      kind: 'maps',
      name: 'Maps',
      trigger: 'manual',
      enabled: true,
      writes: [],
      condition: null,
      refresh_after: null,
      config: { provider: 'serpapi_maps', max_results: 60 },
    },
  ],
  jobs: [
    { id: 'j1', status: 'done', last_error: null, company_id: 'c1', updated_at: '2026-12-04T10:00:00Z', kind: 'backfill', 'payload->>signal_id': ids.signal },
    { id: 'j2', status: 'failed', last_error: 'raw_file_not_found', company_id: 'c2', updated_at: '2026-12-04T10:00:00Z', kind: 'backfill', 'payload->>signal_id': ids.signal },
  ],
};

describe('ScrapeProfileEditor', () => {
  const open = async (options: Parameters<typeof renderWith>[1] = {}) => {
    const result = await renderWith(ScrapeProfileEditor, options);
    await fireEvent.update(await screen.findByLabelText('Scrape profile'), ids.profile);
    await waitFor(() => expect(editorText('Configuration')).toContain('"max_pages": 30'));
    return result;
  };

  it('checks the configuration as you type and blocks saving', async () => {
    await open();
    typeInto('Configuration', '{"crawl": {"max_page": 5, "fetch_strategy": "curl"}}');
    await waitFor(() => expect(problemsOf('Configuration')).toContain('crawl: Unknown key "max_page".'));
    expect(problemsOf('Configuration')).toContain('crawl.fetch_strategy: Use one of: "auto", "httpx", "playwright".');
    expect(button('Save profile').disabled).toBe(true);
  });

  it('saves the profile without touching secrets for a member', async () => {
    const { calls } = await open({ handler: () => ({ status: 200, body: ids.profile }) });
    expect(screen.getByText('Only the owner changes secret references.')).toBeTruthy();
    expect(screen.queryByLabelText('Replace the secret references')).toBeNull();
    typeInto('Configuration', '{"crawl": {"max_pages": 50}}');
    await waitFor(() => expect(button('Save profile').disabled).toBe(false));
    await fireEvent.click(button('Save profile'));
    await waitFor(() =>
      expect(calls).toEqual([{ name: 'save_scrape_profile', body: { p_values: { id: ids.profile, name: 'default', is_default: true, config: { crawl: { max_pages: 50 } } } } }]),
    );
  });

  it('lets the owner replace secret references', async () => {
    const { calls } = await open({ role: 'owner', handler: () => ({ status: 200, body: ids.profile }) });
    await fireEvent.click(screen.getByLabelText('Replace the secret references'));
    typeInto('Secret references', '{"proxy_url": "00000000-0000-4000-8000-000000000099:profile:proxy"}');
    await waitFor(() => expect(button('Save profile').disabled).toBe(false));
    await fireEvent.click(button('Save profile'));
    await waitFor(() => expect(calls[0]?.body).toMatchObject({ p_values: { secret_refs: { proxy_url: '00000000-0000-4000-8000-000000000099:profile:proxy' } } }));
  });

  it('shows the mapped server error for a refused configuration', async () => {
    await open({ handler: refuse('invalid_profile_config', 'preferred_budget') });
    typeInto('Configuration', '{"crawl": {"max_pages": 5, "preferred_budget": 5}}');
    await waitFor(() => expect(button('Save profile').disabled).toBe(false));
    await fireEvent.click(button('Save profile'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The scrape profile settings are not valid.');
    expect(alert.textContent).toContain('Details: preferred_budget');
  });
});

describe('a first scrape profile', () => {
  it('is the default unless the user unticks it', async () => {
    await renderWith(ScrapeProfileEditor, { views: { scrape_profiles: [] } });
    expect(((await screen.findByLabelText(/^Workspace default/)) as HTMLInputElement).checked).toBe(true);
  });

  it('is not the default when profiles exist', async () => {
    await renderWith(ScrapeProfileEditor);
    expect(((await screen.findByLabelText(/^Workspace default/)) as HTMLInputElement).checked).toBe(false);
  });
});

describe('enricher values', () => {
  it('leaves a missing condition out on create and sends {} on update', () => {
    const draft = { ...enricherToDraft(null), name: 'Qualifier', config: { provider: 'anthropic_claude' } };
    expect(enricherValues(draft, null)).not.toHaveProperty('condition');
    expect(enricherValues(draft, ids.enricher).condition).toEqual({});
    expect(enricherValues({ ...draft, condition: { field: 'a', op: 'exists' } }, null).condition).toEqual({ field: 'a', op: 'exists' });
  });
});

describe('EnricherEditor', () => {
  it('checks settings, condition and writes and saves them together', async () => {
    const { calls } = await renderWith(EnricherEditor, { views: configViews, handler: () => ({ status: 200, body: ids.enricher }) });
    await fireEvent.update(await screen.findByLabelText('Enricher'), ids.enricher);
    await waitFor(() => expect(editorText('Settings')).toContain('serpapi_maps'));
    typeInto('Settings', '{"provider": "serpapi_maps", "max_results": 500, "country": "hu"}');
    await waitFor(() => expect(problemsOf('Settings')).toContain('max_results: Must be at most 120.'));
    expect(problemsOf('Settings')).toContain('country: Has the wrong format.');
    expect(button('Save enricher').disabled).toBe(true);
    typeInto('Settings', '{"provider": "serpapi_maps", "max_results": 100, "country": "HU"}');
    typeInto('Condition', '{"field": "country", "op": "eq", "value": "HU"}');
    typeInto('Writes', '["phone"]');
    await waitFor(() => expect(button('Save enricher').disabled).toBe(false));
    await fireEvent.click(button('Save enricher'));
    await waitFor(() =>
      expect(calls).toEqual([
        {
          name: 'save_enricher',
          body: {
            p_values: {
              id: ids.enricher,
              name: 'Maps',
              trigger: 'manual',
              refresh_after: null,
              enabled: true,
              config: { provider: 'serpapi_maps', max_results: 100, country: 'HU' },
              condition: { field: 'country', op: 'eq', value: 'HU' },
              writes: ['phone'],
            },
          },
        },
      ]),
    );
  });

  it('requires a provider in a new enricher', async () => {
    await renderWith(EnricherEditor);
    await screen.findByLabelText('Settings');
    typeInto('Settings', '{"model": "x"}');
    await waitFor(() => expect(problemsOf('Settings')).toContain('Missing key "provider".'));
  });
});

describe('SignalEditor', () => {
  it('checks the value against the chosen kind', async () => {
    await renderWith(SignalEditor, { views: configViews });
    await fireEvent.update(await screen.findByLabelText('Signal'), ids.signal);
    await waitFor(() => expect(editorText('Value')).toContain('tawk.to'));
    await fireEvent.update(screen.getByLabelText('Looks for'), 'contains');
    await waitFor(() => expect(problemsOf('Value')).toContain('Must be a text.'));
    expect(button('Save signal').disabled).toBe(true);
  });

  it('saves and backfills a signal, showing its jobs', async () => {
    const { calls } = await renderWith(SignalEditor, {
      views: configViews,
      handler: (call) => ({ status: 200, body: call.name === 'backfill_signal' ? 12 : ids.signal }),
    });
    await fireEvent.update(await screen.findByLabelText('Signal'), ids.signal);
    await waitFor(() => expect(editorText('Value')).toContain('tawk.to'));
    typeInto('Value', '["tawk.to", "smartsupp"]');
    await waitFor(() => expect(button('Save signal').disabled).toBe(false));
    await fireEvent.click(button('Save signal'));
    await fireEvent.click(button('Backfill'));
    expect(await screen.findByText('Queued 12 backfill jobs.')).toBeTruthy();
    expect(calls).toEqual([
      {
        name: 'save_signal',
        body: { p_values: { id: ids.signal, name: 'has_chat', field_key: 'has_chat', kind: 'contains_any', value: ['tawk.to', 'smartsupp'], target: 'html', fails_run: false, enabled: true } },
      },
      { name: 'backfill_signal', body: { p_signal_id: ids.signal } },
    ]);
    expect(screen.getByLabelText('Backfill jobs').textContent).toContain('Done');
    expect(screen.queryByText('raw_file_not_found')).toBeNull();
    expect(screen.getByText(/failed for a reason the app cannot show/)).toBeTruthy();
  });
});

describe('WebhookEditor', () => {
  it('keeps a signed address read-only for members and never sends a secret change', async () => {
    const { calls } = await renderWith(WebhookEditor, { views: configViews, handler: () => ({ status: 200, body: ids.webhook }) });
    await fireEvent.update(await screen.findByLabelText('Webhook'), ids.webhook);
    await waitFor(() => expect((screen.getByLabelText('Address') as HTMLInputElement).value).toBe('https://hooks.example.com/won'));
    expect((screen.getByLabelText('Address') as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText('Only the owner sets or changes the signing secret.')).toBeTruthy();
    typeInto('Filter', '{"field": "won", "op": "eq", "value": false}');
    await waitFor(() => expect(button('Save webhook').disabled).toBe(false));
    await fireEvent.click(button('Save webhook'));
    await waitFor(() =>
      expect(calls).toEqual([
        {
          name: 'save_webhook',
          body: { p_values: { id: ids.webhook, event: 'deal.closed', url: 'https://hooks.example.com/won', filter: { field: 'won', op: 'eq', value: false }, options: {} } },
        },
      ]),
    );
  });

  it('lets the owner remove the secret and shows a refused address', async () => {
    const { calls } = await renderWith(WebhookEditor, { role: 'owner', views: configViews, handler: refuse('invalid_url') });
    await fireEvent.update(await screen.findByLabelText('Webhook'), ids.webhook);
    await waitFor(() => expect((screen.getByLabelText('Address') as HTMLInputElement).disabled).toBe(false));
    await fireEvent.click(screen.getByLabelText('Stop signing (remove the secret reference)'));
    await fireEvent.click(button('Save webhook'));
    expect((await screen.findByRole('alert')).textContent).toContain('Use a public https:// address.');
    expect(calls[0]?.body).toMatchObject({ p_values: { secret_ref: null } });
  });

  it('checks the filter as a condition', async () => {
    await renderWith(WebhookEditor);
    await screen.findByLabelText('Filter');
    typeInto('Filter', '{"field": "won", "op": "is"}');
    await waitFor(() => expect(problemsOf('Filter')).toContain('op: Use one of'));
  });
});

describe('WorkspaceSettingsEditor', () => {
  const workspace = (role: string) => ({ workspaces: [{ id: 'ws-1', name: 'Test', role, settings: { recrawl_after_days: 90, packs: { base: 1 } } }] });

  it('is read-only for members', async () => {
    await renderWith(WorkspaceSettingsEditor, { views: workspace('member') });
    await waitFor(() => expect(editorText('Workspace settings')).toContain('"recrawl_after_days": 90'));
    expect(screen.getByText('Only the owner changes workspace settings.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save workspace settings' })).toBeNull();
    expect(screen.getByLabelText('Workspace settings').getAttribute('contenteditable')).toBe('false');
  });

  it('lets the owner save, clearing removed keys', async () => {
    const { calls } = await renderWith(WorkspaceSettingsEditor, { role: 'owner', views: workspace('owner'), handler: () => ({ status: 200, body: {} }) });
    await waitFor(() => expect(editorText('Workspace settings')).toContain('"recrawl_after_days": 90'));
    typeInto('Workspace settings', '{"ingest_per_minute": 0}');
    await waitFor(() => expect(problemsOf('Workspace settings')).toContain('ingest_per_minute: Must be at least 1.'));
    typeInto('Workspace settings', '{"ingest_per_minute": 60}');
    await waitFor(() => expect(button('Save workspace settings').disabled).toBe(false));
    await fireEvent.click(button('Save workspace settings'));
    await waitFor(() => expect(calls).toEqual([{ name: 'update_workspace_settings', body: { p_values: { ingest_per_minute: 60, recrawl_after_days: null } } }]));
  });

  it('never clears the installed packs', () => {
    expect(workspaceSettingsChange({ packs: { base: 1 }, recrawl_after_days: 9 }, {})).toEqual({ recrawl_after_days: null });
  });
});
