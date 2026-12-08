import { fireEvent, screen, waitFor, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { RouterView } from 'vue-router';
import type { Answer, ApiCall } from '../../packages/ui/test/mockCrm';
import { ids, views } from '../../packages/ui/test/settings/fixtures';
import { renderInApp } from './renderInApp';

const ok = (): Answer => ({ status: 200, body: ids.campaign });

const renderSetup = (rpc: (call: ApiCall) => Answer | undefined = ok) => renderInApp(RouterView, { path: `/campaigns/${ids.campaign}/setup`, rest: views, rpc });

async function campaignSection() {
  const section = await screen.findByRole('region', { name: 'Campaign' });
  const input = (await within(section).findByLabelText('Name')) as HTMLInputElement;
  await waitFor(() => expect(input.value).toBe('Spring outreach'));
  return { section, input };
}

async function renameCampaign(name: string) {
  const { input } = await campaignSection();
  await fireEvent.update(input, name);
}

describe('campaign setup tab', () => {
  it('shows every part of the campaign setup on one page, with the save in one bar', async () => {
    await renderSetup();
    for (const title of ['Campaign', 'Qualification rules', 'Outcome reasons', 'Sequence', 'Stages']) {
      expect(await screen.findByRole('region', { name: title })).toBeTruthy();
    }
    expect(screen.queryByRole('button', { name: 'Save campaign' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Save stages/ })).toBeNull();
  });

  it("edits only the campaign's own pipeline in the Stages section", async () => {
    await renderSetup();
    const stages = await screen.findByRole('region', { name: 'Stages' });
    await waitFor(() => expect((within(stages).getByLabelText('Name') as HTMLInputElement).value).toBe('Outreach'));
    expect(within(stages).queryByText('New pipeline…')).toBeNull();
  });

  it('warns that a stage change reaches every campaign on the same pipeline', async () => {
    await renderInApp(RouterView, {
      path: `/campaigns/${ids.campaign}/setup`,
      rest: { ...views, campaigns: [...(views.campaigns ?? []), { ...views.campaigns?.[0], id: 'camp-2', name: 'Other' }] },
    });
    expect(await screen.findByText(/This pipeline is shared by 2 campaigns/)).toBeTruthy();
  });

  it('collects unsaved changes in one bar that saves them all', async () => {
    const { calls } = await renderSetup();
    await renameCampaign('Autumn');
    const bar = await screen.findByRole('region', { name: 'Unsaved changes' });
    expect(bar.textContent).toContain('Unsaved changes in');
    expect(within(bar).getByRole('button', { name: 'Campaign' })).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Save all' }));
    await waitFor(() => expect(calls.map((call) => call.name)).toEqual(['update_campaign']));
  });

  it('blocks Save all while a field is invalid', async () => {
    await renderSetup();
    await renameCampaign('');
    await fireEvent.click(await screen.findByRole('button', { name: 'Save all' }));
    expect(await screen.findByText('Fix the marked fields before saving.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save all' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('says so when the server refuses a save, and keeps the changes', async () => {
    await renderSetup(() => ({ status: 400, body: { code: '42501', message: 'forbidden', details: '', hint: null } }));
    await renameCampaign('Autumn');
    await fireEvent.click(await screen.findByRole('button', { name: 'Save all' }));
    expect(await screen.findByText('Some changes could not be saved. The sections still marked show why.')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Unsaved changes' })).toBeTruthy();
  });

  it('asks before leaving with unsaved changes and stays when cancelled', async () => {
    const { router } = await renderSetup();
    await renameCampaign('Autumn');
    await router.push('/campaigns');
    expect(await screen.findByText('Save changes first?')).toBeTruthy();
    expect(router.currentRoute.value.name).toBe('campaign-setup');
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(router.currentRoute.value.name).toBe('campaign-setup');
    await router.push('/campaigns');
    expect(await screen.findByText('Save changes first?')).toBeTruthy();
  });

  it('leaves after discarding the changes', async () => {
    const { router } = await renderSetup();
    await renameCampaign('Autumn');
    await router.push('/campaigns');
    await fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await expect.poll(() => router.currentRoute.value.name).toBe('campaigns');
  });

  it('says so when the campaign does not exist in this workspace', async () => {
    await renderInApp(RouterView, { path: '/campaigns/missing/setup', rest: views });
    expect(await screen.findByText('This campaign does not exist in this workspace, or it was removed.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to campaigns' }).getAttribute('href')).toBe('/campaigns');
  });
});
