import { fireEvent, screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import AppShell from '../src/layout/AppShell.vue';
import { renderInApp } from './renderInApp';

const TWO_WORKSPACES = {
  workspaces: [
    { id: 'ws-1', name: 'Test', role: 'owner' },
    { id: 'ws-2', name: 'Other', role: 'owner' },
  ],
};

const renderShell = (path = '/campaigns', rest = {}) => renderInApp(AppShell, { path, rest, slots: { default: 'page content' } });

describe('app shell', () => {
  it('marks the current section in the main navigation', async () => {
    await renderShell();
    const link = await screen.findByRole('link', { name: 'Campaigns' });
    expect(link.getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('page content')).toBeTruthy();
  });

  it('keeps the section marked on a page inside it', async () => {
    await renderShell('/campaigns/camp-1/setup');
    expect((await screen.findByRole('link', { name: 'Campaigns' })).getAttribute('aria-current')).toBe('page');
  });

  it('goes back to the campaign list when the workspace changes, since a campaign belongs to one workspace', async () => {
    const { router, crm } = await renderShell('/campaigns/camp-1/setup', TWO_WORKSPACES);
    await fireEvent.update(await screen.findByLabelText('Workspace'), 'ws-2');
    await expect.poll(() => crm.useSessionStore().workspace?.id).toBe('ws-2');
    expect(router.currentRoute.value.name).toBe('campaigns');
  });

  it('shows the workspace and signs out', async () => {
    const { crm } = await renderShell();
    expect(await screen.findByText('Test')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await expect.poll(() => crm.useSessionStore().status).toBe('signed_out');
  });
});
