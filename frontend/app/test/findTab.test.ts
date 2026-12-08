import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { RouterView } from 'vue-router';
import { ids, views } from '../../packages/ui/test/settings/fixtures';
import { renderInApp } from './renderInApp';

describe('campaign find tab', () => {
  it('shows Maps search and the paste box side by side', async () => {
    await renderInApp(RouterView, { path: `/campaigns/${ids.campaign}/find`, rest: views });
    expect(await screen.findByRole('region', { name: 'Search Google Maps' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Paste domains' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Find' }).getAttribute('aria-current')).toBe('page');
    expect(screen.queryByText(/This campaign is finished/)).toBeNull();
  });

  it('says up front when Maps search is not set up, and keeps pasting open', async () => {
    await renderInApp(RouterView, { path: `/campaigns/${ids.campaign}/find`, rest: { ...views, enrichers: [] } });
    expect(await screen.findByText(/Maps search is not set up for this workspace yet/)).toBeTruthy();
    expect((screen.getByLabelText('What to search for') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText('Domains') as HTMLTextAreaElement).disabled).toBe(false);
  });

  it('locks adding on a finished campaign', async () => {
    const finished = { ...views, campaigns: (views.campaigns ?? []).map((c) => ({ ...c, status: 'finished' })) };
    await renderInApp(RouterView, { path: `/campaigns/${ids.campaign}/find`, rest: finished });
    expect(await screen.findByText(/This campaign is finished/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Search' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Check domains' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText('Domains') as HTMLTextAreaElement).disabled).toBe(true);
    expect(screen.queryByText('Choose a campaign first.')).toBeNull();
    expect(screen.getByRole('link', { name: 'Reopen it on the Setup tab' })).toBeTruthy();
  });
});
