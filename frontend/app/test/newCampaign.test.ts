import { fireEvent, screen, waitFor, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { RouterView } from 'vue-router';
import { ids, views } from '../../packages/ui/test/settings/fixtures';
import { renderInApp } from './renderInApp';

const renderNew = () => renderInApp(RouterView, { path: '/campaigns/new', rest: views, rpc: () => ({ status: 200, body: ids.campaign }) });

async function nameField() {
  const section = await screen.findByRole('region', { name: 'Campaign' });
  await waitFor(() => expect(within(section).getByText('Outreach · Anna · Draft only')).toBeTruthy());
  return { section, name: within(section).getByLabelText('Name') };
}

describe('new campaign page', () => {
  it('asks only for a name, with the defaults summarised', async () => {
    await renderNew();
    const { section } = await nameField();
    expect(within(section).queryByLabelText('Pipeline')).toBeNull();
    await fireEvent.click(within(section).getByRole('button', { name: 'Change defaults' }));
    expect((within(section).getByLabelText('Pipeline') as HTMLSelectElement).value).toBe(ids.outreach);
  });

  it('opens the new campaign setup right after creating it, without asking about unsaved changes', async () => {
    const { router, calls } = await renderNew();
    const { section, name } = await nameField();
    await fireEvent.update(name, 'Winter');
    await fireEvent.click(within(section).getByRole('button', { name: 'Create campaign' }));
    await expect.poll(() => router.currentRoute.value.fullPath).toBe(`/campaigns/${ids.campaign}/setup`);
    expect(calls.map((call) => call.name)).toEqual(['create_campaign']);
    expect(screen.queryByText('Save changes first?')).toBeNull();
  });

  it('asks before leaving a half-filled new campaign', async () => {
    const { router } = await renderNew();
    const { name } = await nameField();
    await fireEvent.update(name, 'Winter');
    await router.push('/campaigns');
    expect(await screen.findByText('Save changes first?')).toBeTruthy();
    expect(router.currentRoute.value.name).toBe('campaign-new');
  });
});
