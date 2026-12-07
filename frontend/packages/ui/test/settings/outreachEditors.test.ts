import { fireEvent, screen, waitFor, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { SequenceEditor, TemplateEditor } from '../../src';
import { ids, refuse, renderWith, views } from './fixtures';

const input = (name: string) => screen.getByLabelText(name) as HTMLInputElement | HTMLSelectElement;

const previewViews = {
  campaign_board: [
    {
      id: ids.lead,
      campaign_id: ids.campaign,
      company_id: ids.company,
      contact_id: ids.contact,
      company_name: 'Example Ltd',
      contact_name: 'Bea Example',
      contact_email: 'bea@example.test',
      crawl_status: 'done',
      attributes: {},
      created_at: '2026-12-02T09:00:00Z',
    },
  ],
  companies: [{ id: ids.company, name: 'Example Ltd', legal_name: null, attributes: { brand: '' } }],
  contacts: [{ id: ids.contact, full_name: 'Bea Example', email: 'bea@example.test', attributes: {} }],
};

describe('SequenceEditor', () => {
  it('shows the steps with their template key and saves the edited list', async () => {
    const { calls } = await renderWith(SequenceEditor, { props: { campaignId: ids.campaign } });
    await waitFor(() => expect(input('Template of step 1').value).toBe('first-touch'));
    await fireEvent.click(screen.getByRole('button', { name: 'Add call' }));
    await fireEvent.update(input('Days before step 2'), '3');
    await fireEvent.click(screen.getByRole('button', { name: 'Add email' }));
    await fireEvent.update(input('Days before step 3'), '7');
    expect(screen.getByText('Choose a template.')).toBeTruthy();
    await fireEvent.update(input('Template of step 3'), 'first-touch');
    await fireEvent.click(screen.getByRole('button', { name: 'Save sequence' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({
      name: 'save_sequence_steps',
      body: {
        p_campaign_id: ids.campaign,
        p_steps: [
          { id: ids.step, channel: 'email', delay_days: 0, template_id: ids.templateV1 },
          { channel: 'call', delay_days: 3 },
          { channel: 'email', delay_days: 7, template_id: ids.templateV2 },
        ],
      },
    });
  });

  it('blocks a negative or broken delay and warns when a call comes first', async () => {
    await renderWith(SequenceEditor, { props: { campaignId: ids.campaign } });
    await waitFor(() => expect(input('Template of step 1').value).toBe('first-touch'));
    await fireEvent.click(screen.getByRole('button', { name: 'Add call' }));
    await fireEvent.update(input('Days before step 2'), '-1');
    expect(screen.getByText('Enter a whole number of days, 0 or more.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save sequence' }) as HTMLButtonElement).disabled).toBe(true);
    await fireEvent.click(screen.getByRole('button', { name: 'Move step 2 up' }));
    expect(screen.getByText(/Start with an email step/)).toBeTruthy();
  });

  it('shows a server refusal', async () => {
    await renderWith(SequenceEditor, { props: { campaignId: ids.campaign }, handler: refuse('template_required') });
    await waitFor(() => expect(input('Template of step 1').value).toBe('first-touch'));
    await fireEvent.click(screen.getByRole('button', { name: 'Add call' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Save sequence' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Every email step needs a template.');
  });
});

describe('TemplateEditor', () => {
  const open = async (options: Parameters<typeof renderWith>[1] = {}) => {
    const result = await renderWith(TemplateEditor, options);
    await waitFor(() => expect(screen.getByRole('option', { name: 'first-touch (v2)' })).toBeTruthy());
    await fireEvent.update(input('Template'), 'first-touch');
    await waitFor(() => expect(input('Subject').value).toBe('Hello {{name}}'));
    return result;
  };

  it('loads the active version, lists versions and placeholders', async () => {
    await open();
    expect(input('Key').disabled).toBe(true);
    const placeholders = screen.getByLabelText('Placeholders');
    expect(within(placeholders).getAllByText(/./).map((n) => n.textContent)).toEqual(['Placeholders:', 'brand', 'full_name', 'name', 'sender_name']);
    expect(screen.getByText('Active')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Activate v1' })).toBeTruthy();
  });

  it('saves a new version of the key', async () => {
    const { calls } = await open({ handler: () => ({ status: 200, body: 'new-version' }) });
    await fireEvent.update(input('Subject'), 'Hello again {{ name }}');
    await fireEvent.click(screen.getByLabelText('Make the new version active right away'));
    await fireEvent.click(screen.getByRole('button', { name: 'Save as new version' }));
    await waitFor(() =>
      expect(calls).toEqual([
        { name: 'save_template', body: { p_values: { key: 'first-touch', subject: 'Hello again {{ name }}', body: views.templates?.[0]?.body, activate: false } } },
      ]),
    );
  });

  it('activates an older version', async () => {
    const { calls } = await open();
    await fireEvent.click(screen.getByRole('button', { name: 'Activate v1' }));
    await waitFor(() => expect(calls).toEqual([{ name: 'activate_template', body: { p_id: ids.templateV1 } }]));
  });

  it('flags invalid placeholders and a bad key before saving', async () => {
    const { calls } = await renderWith(TemplateEditor);
    await fireEvent.update(await screen.findByLabelText('Key'), 'First Touch');
    await fireEvent.update(input('Subject'), 'Hi {{Brand-Name}}');
    await fireEvent.update(input('Body'), 'Text');
    await fireEvent.click(screen.getByRole('button', { name: 'Save as new version' }));
    expect(screen.getByText('Lowercase letters, digits, _ and -, starting with a letter or digit.')).toBeTruthy();
    expect(screen.getByText(/Not a valid placeholder: \{\{Brand-Name\}\}/)).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it('shows a server refusal with its details', async () => {
    await open({ handler: refuse('invalid_placeholder', '{{Bad}}') });
    await fireEvent.update(input('Body'), 'Changed');
    await fireEvent.click(screen.getByRole('button', { name: 'Save as new version' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('A placeholder is not valid.');
    expect(alert.textContent).toContain('Details: {{Bad}}');
  });

  it('previews the text on a lead and marks missing placeholders', async () => {
    await open({ views: previewViews });
    await waitFor(() => expect(screen.getByRole('option', { name: 'Example Ltd · Bea Example' })).toBeTruthy());
    await fireEvent.update(input('Preview lead'), ids.lead);
    const preview = await screen.findByLabelText('Preview');
    await waitFor(() => expect(preview.textContent).toContain('Hello Example Ltd'));
    expect(preview.textContent).toContain('Dear Bea Example,');
    expect(within(preview).getByTitle('No value for brand').textContent).toBe('{{brand}}');
    expect(within(preview).queryByTitle('No value for sender_name')).toBeNull();
    expect(screen.getByText(/Missing for this lead: brand\./)).toBeTruthy();
  });
});
