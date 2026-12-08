import { fireEvent, screen, waitFor } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { CampaignForm } from '../../src';
import { ids, refuse, renderWith, views } from './fixtures';

const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement | HTMLSelectElement;

describe('CampaignForm', () => {
  it('starts a new campaign from the latest campaign, so only a name is needed', async () => {
    const { calls } = await renderWith(CampaignForm, { handler: () => ({ status: 200, body: ids.campaign }) });
    await waitFor(() => expect(field('Pipeline').value).toBe(ids.outreach));
    await waitFor(() => expect(field('Sender').value).toBe(ids.sender));
    await fireEvent.update(field('Name'), 'Winter');
    await fireEvent.click(screen.getByRole('button', { name: 'Create campaign' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body).toMatchObject({ p_values: { name: 'Winter', pipeline_id: ids.outreach, sender_identity_id: ids.sender } });
  });

  it('shows field errors instead of calling the server when required fields are missing', async () => {
    const otherSender = { ...views.sender_identities?.[0], id: 'sender-2', email: 'ben@agency.example' };
    const otherPipeline = { ...views.pipelines?.[0], id: 'pipe-2', name: 'Second outreach' };
    const { calls } = await renderWith(CampaignForm, {
      handler: () => ({ status: 200, body: ids.campaign }),
      views: { campaigns: [], sender_identities: [...(views.sender_identities ?? []), otherSender], pipelines: [...(views.pipelines ?? []), otherPipeline] },
    });
    await waitFor(() => expect(screen.getByRole('option', { name: 'Second outreach' })).toBeTruthy());
    await fireEvent.click(screen.getByRole('button', { name: 'Create campaign' }));
    expect(screen.getByText('Give the campaign a name.')).toBeTruthy();
    expect(screen.getByText('Choose a pipeline.')).toBeTruthy();
    expect(screen.getByText('Choose a sender.')).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it('creates a campaign with the documented values and settings', async () => {
    const { calls, emitted } = await renderWith(CampaignForm, { handler: () => ({ status: 200, body: ids.campaign }) });
    await fireEvent.update(field('Name'), '  Autumn  ');
    await waitFor(() => expect(screen.getByRole('option', { name: 'Outreach' })).toBeTruthy());
    await fireEvent.update(field('Pipeline'), ids.outreach);
    await waitFor(() => expect(screen.getByRole('option', { name: 'Anna <anna@agency.example>' })).toBeTruthy());
    await fireEvent.update(field('Sender'), ids.sender);
    await fireEvent.click(screen.getByLabelText(/^Scheduled/));
    await fireEvent.update(field('Send delay in minutes (optional)'), '30');
    await waitFor(() => expect(screen.getAllByRole('option', { name: 'Contacted' }).length).toBeGreaterThan(0));
    await fireEvent.update(field('Stage when an email is sent (optional)'), 'contacted');
    await fireEvent.click(screen.getByRole('button', { name: 'Create campaign' }));
    await waitFor(() => expect(emitted('saved')).toEqual([[ids.campaign]]));
    expect(calls).toEqual([
      {
        name: 'create_campaign',
        body: {
          p_values: {
            name: 'Autumn',
            pipeline_id: ids.outreach,
            sender_identity_id: ids.sender,
            scrape_profile_id: null,
            default_send_mode: 'scheduled',
            settings: { stage_on_sent: 'contacted', send_delay_minutes: 30 },
          },
        },
      },
    ]);
  });

  it('rejects a delay that is not a whole number', async () => {
    await renderWith(CampaignForm);
    await fireEvent.click(screen.getByLabelText(/^Scheduled/));
    await fireEvent.update(field('Send delay in minutes (optional)'), 'soon');
    await fireEvent.click(screen.getByRole('button', { name: 'Create campaign' }));
    expect(screen.getByText('Enter a whole number of minutes, 0 or more.')).toBeTruthy();
  });

  it('updates only what changed, sending the settings as a whole', async () => {
    const { calls } = await renderWith(CampaignForm, { props: { campaignId: ids.campaign } });
    await waitFor(() => expect(screen.getAllByRole('option', { name: 'Replied' }).length).toBeGreaterThan(0));
    const save = screen.getByRole('button', { name: 'Save campaign' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await fireEvent.update(field('Stage when the lead replies (optional)'), 'replied');
    await fireEvent.update(field('Status'), 'paused');
    await fireEvent.click(save);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({
      name: 'update_campaign',
      body: { p_id: ids.campaign, p_values: { settings: { stage_on_sent: 'contacted', stage_on_reply: 'replied' }, status: 'paused' } },
    });
    expect(await screen.findByText('Saved.')).toBeTruthy();
  });

  it('shows a refused stage next to the field that names it', async () => {
    await renderWith(CampaignForm, { props: { campaignId: ids.campaign }, handler: refuse('unknown_campaign_stage', 'replied') });
    await waitFor(() => expect(screen.getAllByRole('option', { name: 'Replied' }).length).toBeGreaterThan(0));
    await fireEvent.update(field('Stage when the lead replies (optional)'), 'replied');
    await fireEvent.click(screen.getByRole('button', { name: 'Save campaign' }));
    expect((await screen.findByRole('alert')).textContent).toBe('The campaign settings name a stage the pipeline does not have.');
  });

  it('shows other refusals with their user text only, never raw server details', async () => {
    await renderWith(CampaignForm, { props: { campaignId: ids.campaign }, handler: refuse('invalid_campaign_settings', 'send_delay_minutes') });
    await waitFor(() => expect(field('Name').value).toBe('Spring outreach'));
    await fireEvent.update(field('Name'), 'Renamed');
    await fireEvent.click(screen.getByRole('button', { name: 'Save campaign' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The campaign settings are not valid.');
    expect(alert.textContent).not.toContain('send_delay_minutes');
  });

  it('locks the pipeline once the campaign has leads', async () => {
    await renderWith(CampaignForm, { props: { campaignId: ids.campaign }, views: { campaign_board: [{ id: ids.lead, campaign_id: ids.campaign }] } });
    await waitFor(() => expect((field('Pipeline') as HTMLSelectElement).disabled).toBe(true));
    expect(screen.getByText('This campaign has leads, so its pipeline cannot change.')).toBeTruthy();
  });

  it('keeps the pipeline open without leads and clears stages the new pipeline lacks', async () => {
    await renderWith(CampaignForm, { props: { campaignId: ids.campaign } });
    await waitFor(() => expect((field('Stage when an email is sent (optional)') as HTMLSelectElement).value).toBe('contacted'));
    expect((field('Pipeline') as HTMLSelectElement).disabled).toBe(false);
    await fireEvent.update(field('Pipeline'), ids.sales);
    await waitFor(() => expect((field('Stage when an email is sent (optional)') as HTMLSelectElement).value).toBe(''));
  });

  it('cannot be saved by a role without client rights', async () => {
    await renderWith(CampaignForm, { role: 'worker' });
    expect(screen.queryByRole('button', { name: 'Create campaign' })).toBeNull();
    expect(screen.getByText('Your role cannot change this.')).toBeTruthy();
  });
});
