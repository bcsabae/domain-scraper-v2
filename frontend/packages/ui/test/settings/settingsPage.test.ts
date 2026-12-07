import { fireEvent, render, screen, waitFor } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { defineComponent, h } from 'vue';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';
import SettingsPage from '../../../../playground/src/pages/SettingsPage.vue';
import { NoticeHost } from '../../src';
import { mockCrm, type RpcHandler } from '../mockCrm';
import { ids, views } from './fixtures';

const Shell = defineComponent(() => () => [h(RouterView), h(NoticeHost)]);

async function openSettings(options: { query?: Record<string, string>; handler?: RpcHandler } = {}) {
  const { crm, calls } = await mockCrm('owner', options.handler, views);
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/settings', component: SettingsPage }] });
  await router.push({ path: '/settings', query: options.query ?? {} });
  const result = render(Shell, { global: { plugins: [crm, router] } });
  return { ...result, crm, router, calls };
}

const picker = () => screen.getByLabelText('Campaign') as HTMLSelectElement;
const nameInput = () => screen.getAllByLabelText('Name')[0] as HTMLInputElement;

async function chooseCampaign() {
  await waitFor(() => expect(screen.getByRole('option', { name: 'Spring outreach (active)' })).toBeTruthy());
  await fireEvent.update(picker(), ids.campaign);
  await waitFor(() => expect(nameInput().value).toBe('Spring outreach'));
}

describe('settings page selection', () => {
  it('keeps the chosen campaign when the lists refetch', async () => {
    const { crm, router } = await openSettings();
    await chooseCampaign();
    expect(router.currentRoute.value.query.campaign).toBe(ids.campaign);
    for (let round = 0; round < 3; round += 1) {
      await crm.queryClient.invalidateQueries();
      await waitFor(() => expect(crm.queryClient.isFetching()).toBe(0));
    }
    expect(picker().value).toBe(ids.campaign);
    expect(nameInput().value).toBe('Spring outreach');
    expect(screen.getByRole('region', { name: 'Stages' })).toBeTruthy();
  });

  it('keeps the chosen campaign and tab when the page is mounted again', async () => {
    const first = await openSettings();
    await chooseCampaign();
    const query = { ...first.router.currentRoute.value.query } as Record<string, string>;
    first.unmount();
    await openSettings({ query });
    await waitFor(() => expect(picker().value).toBe(ids.campaign));
    expect(screen.getByRole('tab', { name: 'Campaign setup', selected: true })).toBeTruthy();
  });

  it('shows the settings areas as tabs', async () => {
    const { router } = await openSettings();
    await fireEvent.click(screen.getByRole('tab', { name: 'Do-not-contact' }));
    await waitFor(() => expect(router.currentRoute.value.query.tab).toBe('do-not-contact'));
    expect(screen.getByRole('tab', { name: 'Do-not-contact', selected: true })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Do-not-contact' })).toBeTruthy();
  });
});

describe('settings page unsaved guard', () => {
  it('asks before switching campaign and keeps the edit on Cancel', async () => {
    const { router } = await openSettings();
    await chooseCampaign();
    await fireEvent.update(nameInput(), 'Autumn outreach');
    await fireEvent.update(picker(), '__new');
    expect(await screen.findByRole('dialog', { name: 'Save changes first?' })).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(picker().value).toBe(ids.campaign);
    expect(nameInput().value).toBe('Autumn outreach');
    expect(router.currentRoute.value.query.campaign).toBe(ids.campaign);
  });

  it('switches campaign after Discard and drops the edit', async () => {
    const { router, calls } = await openSettings();
    await chooseCampaign();
    await fireEvent.update(nameInput(), 'Autumn outreach');
    await fireEvent.update(picker(), '__new');
    await fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(router.currentRoute.value.query.campaign).toBeUndefined());
    await waitFor(() => expect(picker().value).toBe('__new'));
    expect(nameInput().value).toBe('');
    expect(calls).toEqual([]);
  });

  it('saves first, then switches tab, on Save and continue', async () => {
    const { router, calls } = await openSettings({ handler: () => ({ status: 204 }) });
    await chooseCampaign();
    await fireEvent.update(nameInput(), 'Autumn outreach');
    await fireEvent.click(screen.getByRole('tab', { name: 'Templates' }));
    expect(router.currentRoute.value.query.tab).toBeUndefined();
    await fireEvent.click(await screen.findByRole('button', { name: 'Save and continue' }));
    await waitFor(() => expect(router.currentRoute.value.query.tab).toBe('templates'));
    expect(calls).toEqual([{ name: 'update_campaign', body: { p_id: ids.campaign, p_values: { name: 'Autumn outreach' } } }]);
  });

  it('switches without asking when nothing changed', async () => {
    const { router } = await openSettings();
    await chooseCampaign();
    await waitFor(() => expect((screen.getByLabelText('Stage of rule 2') as HTMLSelectElement).value).toBe('strong'));
    await waitFor(() => expect((screen.getByLabelText('Template of step 1') as HTMLSelectElement).value).toBe('first-touch'));
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    await fireEvent.click(screen.getByRole('tab', { name: 'Webhooks' }));
    await waitFor(() => expect(router.currentRoute.value.query.tab).toBe('webhooks'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('settings sections', () => {
  it('mark unsaved changes in the header and announce a save', async () => {
    await openSettings({ handler: () => ({ status: 204 }) });
    await chooseCampaign();
    const section = screen.getByRole('region', { name: 'Spring outreach' });
    expect(section.textContent).not.toContain('Unsaved changes');
    await fireEvent.update(nameInput(), 'Autumn outreach');
    await waitFor(() => expect(section.querySelector('header')?.textContent).toContain('Unsaved changes'));
    expect(screen.getByRole('region', { name: 'Stages' }).querySelector('header')?.textContent).not.toContain('Unsaved changes');
    await fireEvent.click(screen.getByRole('button', { name: 'Save campaign' }));
    expect((await screen.findByText('Spring outreach saved.')).closest('[role="status"]')).toBeTruthy();
  });
});
