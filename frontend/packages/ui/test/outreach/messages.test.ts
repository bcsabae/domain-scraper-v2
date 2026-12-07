import { fireEvent, render, screen, waitFor, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { DraftMessageButton, MessageReview, MessageView, ScheduleForm, SendChoices } from '../../src';
import { mockCrm, type RpcHandler } from '../mockCrm';
import { viewFailure, viewRoutes, withCrm, type ViewAnswer } from '../review/fixtures';

const message = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
  id,
  enrollment_id: 'e1',
  campaign_id: 'camp-1',
  company_id: 'co-1',
  company_name: `Company ${id}`,
  contact_name: 'Anna',
  to_email: 'anna@shop.example',
  sender_email: 'me@agency.example',
  subject: `Subject ${id}`,
  body: '<b>Hello</b>\nSecond line',
  status,
  direction: 'out',
  delivery: null,
  scheduled_at: null,
  sent_at: null,
  created_at: '2026-12-01T10:00:00Z',
  step_id: 's1',
  ...extra,
});

const steps = [
  { id: 's1', campaign_id: 'camp-1', position: 1 },
  { id: 's2', campaign_id: 'camp-1', position: 2 },
];

function inbox(messages: ReturnType<typeof message>[]): ViewAnswer {
  return (url) => {
    const id = url.searchParams.get('id');
    if (id) return messages.filter((m) => `eq.${m.id}` === id);
    const status = url.searchParams.get('status');
    const direction = url.searchParams.get('direction');
    const stepIn = url.searchParams.get('step_id');
    return messages.filter(
      (m) =>
        (!direction || direction === `eq.${m.direction}`) &&
        (!status || status === `eq.${m.status}` || (status.startsWith('in.') && status.includes(m.status))) &&
        (!stepIn || stepIn.includes(m.step_id)),
    );
  };
}

async function setup(messages: ReturnType<typeof message>[], rpc?: RpcHandler, extra: Record<string, ViewAnswer> = {}) {
  return mockCrm('member', rpc, viewRoutes({ inbox: inbox(messages), sequence_steps: steps, ...extra }));
}

describe('MessageReview', () => {
  it('lists messages per state and shows the selected one read-only, body as text', async () => {
    const all = [
      message('m1', 'draft'),
      message('m2', 'draft', { step_id: 's2' }),
      message('m3', 'scheduled', { scheduled_at: '2026-12-09T08:30:00Z', delivery: 'app_send' }),
      message('m4', 'received', { direction: 'in', sent_at: '2026-12-02T08:00:00Z' }),
    ];
    const { crm } = await setup(all);
    render(MessageReview, { props: { campaignId: 'camp-1' }, ...withCrm(crm) });
    const list = await screen.findByRole('listbox', { name: 'Messages: drafts' });
    expect(within(list).getAllByRole('option')).toHaveLength(2);
    const article = screen.getByRole('article', { name: 'Message' });
    expect(await within(article).findByText('Subject m1')).toBeTruthy();
    expect(article.querySelector('b')).toBeNull();
    expect(within(article).getByText(/<b>Hello<\/b>/)).toBeTruthy();
    expect(within(article).getByText(/cannot be edited here/)).toBeTruthy();

    await fireEvent.click(screen.getByRole('tab', { name: 'Approved and scheduled' }));
    expect(await within(await screen.findByRole('listbox', { name: 'Messages: queued' })).findByText('Company m3')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Unschedule' })).toBeTruthy();

    await fireEvent.click(screen.getByRole('tab', { name: 'Failed' }));
    expect(await screen.findByText('No failed or cancelled emails.')).toBeTruthy();

    await fireEvent.click(screen.getByRole('tab', { name: 'Replies' }));
    expect(await within(await screen.findByRole('listbox', { name: 'Messages: replies' })).findByText('Company m4')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Send choices' })).toBeNull());
  });

  it('shows the empty and error states', async () => {
    const { crm } = await setup([]);
    render(MessageReview, { props: { campaignId: 'camp-1' }, ...withCrm(crm) });
    expect(await screen.findByText('No drafts to review.')).toBeTruthy();
    expect(screen.getByText('Choose a message.')).toBeTruthy();

    const failing = await mockCrm('member', undefined, viewRoutes({ inbox: viewFailure(), sequence_steps: steps }));
    render(MessageReview, { props: { campaignId: 'camp-1' }, ...withCrm(failing.crm) });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('SendChoices', () => {
  const out = (id: string, status: string, extra: Record<string, unknown> = {}) => ({ id, status, direction: 'out', to_email: 'a@b.example', campaign_id: null, ...extra });
  const groupLabels = () => within(screen.getByRole('group', { name: 'Send choices' })).getAllByRole('button').map((b) => b.textContent?.trim());

  it.each([
    ['draft', ['Approve', 'Create Gmail draft', 'Send now', 'I sent it myself', 'Schedule…']],
    ['approved', ['Create Gmail draft', 'Send now', 'I sent it myself', 'Schedule…']],
    ['scheduled', ['Create Gmail draft', 'Send now', 'Unschedule', 'I sent it myself', 'Schedule…']],
  ])('offers the right choices for a %s message', async (status, labels) => {
    const { crm } = await mockCrm('member');
    render(SendChoices, { props: { message: out('m1', status) }, ...withCrm(crm) });
    expect(groupLabels()).toEqual(labels);
    expect(screen.getByText(/edit it in Gmail and send it there/)).toBeTruthy();
  });

  it('names Approve after a draft-only campaign and approves right away', async () => {
    const { crm, calls } = await mockCrm('member', undefined, viewRoutes({ campaigns: [{ id: 'camp-1', default_send_mode: 'draft_only', settings: {} }] }));
    const { emitted } = render(SendChoices, { props: { message: out('m1', 'draft', { campaign_id: 'camp-1' }) }, ...withCrm(crm) });
    await fireEvent.click(await screen.findByRole('button', { name: 'Approve: Gmail draft' }));
    await waitFor(() => expect(calls).toEqual([{ name: 'approve_message', body: { p_message_id: 'm1' } }]));
    await waitFor(() => expect(emitted('done')).toHaveLength(1));
  });

  it('confirms Approve when the campaign sends by itself', async () => {
    const { crm, calls } = await mockCrm(
      'member',
      undefined,
      viewRoutes({ campaigns: [{ id: 'camp-1', default_send_mode: 'scheduled', settings: { send_delay_minutes: 30 } }] }),
    );
    render(SendChoices, { props: { message: out('m1', 'draft', { campaign_id: 'camp-1' }) }, ...withCrm(crm) });
    await fireEvent.click(await screen.findByRole('button', { name: 'Approve: send in 30 min' }));
    expect(await screen.findByText('It goes out to a@b.example in 30 minutes. You can unschedule it until then.')).toBeTruthy();
    expect(calls).toEqual([]);
    const confirm = screen.getAllByRole('button', { name: 'Approve: send in 30 min' });
    await fireEvent.click(confirm[confirm.length - 1] as HTMLElement);
    await waitFor(() => expect(calls).toEqual([{ name: 'approve_message', body: { p_message_id: 'm1' } }]));
  });

  it('confirms Approve while the campaign is not known yet', async () => {
    const { crm, calls } = await mockCrm('member', undefined, viewRoutes({ campaigns: [] }));
    render(SendChoices, { props: { message: out('m1', 'draft', { campaign_id: 'camp-1' }) }, ...withCrm(crm) });
    await fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(await screen.findByText("Depending on the campaign's send mode, approving may send it to a@b.example right away.")).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it('creates a Gmail draft right away', async () => {
    const { crm, calls } = await mockCrm('member');
    render(SendChoices, { props: { message: out('m1', 'scheduled') }, ...withCrm(crm) });
    await fireEvent.click(screen.getByRole('button', { name: 'Create Gmail draft' }));
    await waitFor(() => expect(calls).toEqual([{ name: 'create_gmail_draft', body: { p_message_id: 'm1' } }]));
  });

  it('locks every choice while one is running', async () => {
    let release!: () => void;
    const { crm, calls } = await mockCrm('member', () => new Promise((resolve) => (release = () => resolve({ status: 204, body: undefined }))));
    render(SendChoices, { props: { message: out('m1', 'draft') }, ...withCrm(crm) });
    await fireEvent.click(screen.getByRole('button', { name: 'Create Gmail draft' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    for (const name of ['Approve', 'Send now', 'I sent it myself', 'Schedule…']) {
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    await fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    release();
    await waitFor(() => expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(false));
    expect(calls.map((c) => c.name)).toEqual(['create_gmail_draft']);
  });

  it('asks before sending now and before marking as sent', async () => {
    const { crm, calls } = await mockCrm('member');
    render(SendChoices, { props: { message: out('m1', 'approved') }, ...withCrm(crm) });
    await fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    expect(calls).toEqual([]);
    expect(await screen.findByText('It goes out to a@b.example right away.')).toBeTruthy();
    const confirm = screen.getAllByRole('button', { name: 'Send now' });
    await fireEvent.click(confirm[confirm.length - 1] as HTMLElement);
    await waitFor(() => expect(calls).toEqual([{ name: 'send_now', body: { p_message_id: 'm1' } }]));

    await fireEvent.click(await screen.findByRole('button', { name: 'I sent it myself' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Mark as sent' }));
    await waitFor(() => expect(calls.map((c) => c.name)).toEqual(['send_now', 'mark_sent']));
  });

  it('unschedules a scheduled message', async () => {
    const { crm, calls } = await mockCrm('member');
    render(SendChoices, { props: { message: out('m3', 'scheduled') }, ...withCrm(crm) });
    await fireEvent.click(screen.getByRole('button', { name: 'Unschedule' }));
    await waitFor(() => expect(calls).toEqual([{ name: 'unschedule_message', body: { p_message_id: 'm3' } }]));
  });

  it('shows a refused send', async () => {
    const { crm } = await mockCrm('member', () => ({ status: 400, body: { code: '22023', message: 'recipient_suppressed', details: '' } }));
    render(SendChoices, { props: { message: out('m1', 'draft') }, ...withCrm(crm) });
    await fireEvent.click(screen.getByRole('button', { name: 'Create Gmail draft' }));
    expect((await screen.findByRole('alert')).textContent).toBe('This recipient is on the do-not-contact list.');
  });

  it('opens the schedule dialog', async () => {
    const { crm } = await mockCrm('member');
    render(SendChoices, { props: { message: out('m1', 'draft') }, ...withCrm(crm) });
    await fireEvent.click(screen.getByRole('button', { name: 'Schedule…' }));
    expect(await screen.findByText('Schedule this email')).toBeTruthy();
    expect(screen.getByLabelText('Send at')).toBeTruthy();
  });
});

describe('ScheduleForm', () => {
  const now = () => new Date(2026, 11, 7, 10, 0);

  it('refuses an empty or past time without calling the API', async () => {
    const { crm, calls } = await mockCrm('member');
    render(ScheduleForm, { props: { messageId: 'm1', now }, ...withCrm(crm) });
    await fireEvent.click(screen.getByRole('button', { name: 'Schedule' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Choose a date and time.');
    await fireEvent.update(screen.getByLabelText('Send at'), '2026-12-07T09:00');
    expect((await screen.findByRole('alert')).textContent).toBe('Choose a time in the future.');
    await fireEvent.click(screen.getByRole('button', { name: 'Schedule' }));
    expect(calls).toEqual([]);
  });

  it('schedules a future time as an ISO timestamp', async () => {
    const { crm, calls } = await mockCrm('member');
    const { emitted } = render(ScheduleForm, { props: { messageId: 'm1', now }, ...withCrm(crm) });
    await fireEvent.update(screen.getByLabelText('Send at'), '2026-12-08T08:30');
    await fireEvent.click(screen.getByRole('button', { name: 'Schedule' }));
    const sendAt = new Date(2026, 11, 8, 8, 30).toISOString();
    await waitFor(() => expect(calls).toEqual([{ name: 'schedule_message', body: { p_message_id: 'm1', p_send_at: sendAt } }]));
    await waitFor(() => expect(emitted('scheduled')).toEqual([[sendAt]]));
  });

  it('shows the server refusal', async () => {
    const { crm } = await mockCrm('member', () => ({ status: 400, body: { code: '22023', message: 'send_at_in_past', details: '' } }));
    render(ScheduleForm, { props: { messageId: 'm1', now }, ...withCrm(crm) });
    await fireEvent.update(screen.getByLabelText('Send at'), '2026-12-08T08:30');
    await fireEvent.click(screen.getByRole('button', { name: 'Schedule' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Choose a time in the future.');
  });
});

describe('MessageView', () => {
  it('shows why a send failed, with the advice and a way to draft again', async () => {
    const jobs: ViewAnswer = (url) =>
      url.searchParams.get('kind') === 'eq.send' && url.searchParams.get('payload->>message_id') === 'eq.m5'
        ? [{ id: 'j1', status: 'failed', last_error: 'recipient_suppressed', updated_at: '2026-12-02T00:00:00Z' }]
        : [];
    const { crm } = await setup([message('m5', 'failed')], undefined, { jobs });
    render(MessageView, { props: { messageId: 'm5' }, ...withCrm(crm) });
    expect(await screen.findByText('This email was not sent: This recipient is on the do-not-contact list.')).toBeTruthy();
    expect(screen.getByText(/cannot be retried/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Draft again' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Send choices' })).toBeNull();
  });

  it('never shows a raw send error, and explains a cancelled message', async () => {
    const { crm } = await setup([message('m6', 'failed'), message('m7', 'cancelled')], undefined, {
      jobs: [{ id: 'j1', status: 'dead', last_error: 'gmail_token_revoked: invalid_grant at https://oauth2.example/x', updated_at: '2026-12-02T00:00:00Z' }],
    });
    const { unmount } = render(MessageView, { props: { messageId: 'm6' }, ...withCrm(crm) });
    expect(await screen.findByText(/This email was not sent: It failed for a reason the app cannot show/)).toBeTruthy();
    expect(screen.queryByText(/invalid_grant/)).toBeNull();
    unmount();
    render(MessageView, { props: { messageId: 'm7' }, ...withCrm(crm) });
    expect(await screen.findByText(/still waiting when the lead replied/)).toBeTruthy();
  });

  it('shows when a scheduled message goes out and the delivery', async () => {
    const { crm } = await setup([message('m3', 'scheduled', { scheduled_at: '2026-12-09T08:30:00Z', delivery: 'app_send' })]);
    render(MessageView, { props: { messageId: 'm3' }, ...withCrm(crm) });
    expect(await screen.findByText(/^Goes out/)).toBeTruthy();
    expect(screen.getByText('Sent by the app')).toBeTruthy();
  });
});

describe('DraftMessageButton', () => {
  it('drafts a message for a lead', async () => {
    const { crm, calls } = await mockCrm('member', () => ({ status: 200, body: 'msg-1' }));
    const { emitted } = render(DraftMessageButton, { props: { enrollmentId: 'e1' }, ...withCrm(crm) });
    await fireEvent.click(screen.getByRole('button', { name: 'Draft email' }));
    await waitFor(() => expect(calls).toEqual([{ name: 'draft_message', body: { p_enrollment_id: 'e1' } }]));
    await waitFor(() => expect(emitted('drafted')).toEqual([['msg-1']]));
  });

  it('names the missing placeholders of an empty_placeholder refusal', async () => {
    const { crm } = await mockCrm(
      'member',
      () => ({ status: 400, body: { code: '22023', message: 'empty_placeholder', details: 'greeting_name,custom_key' } }),
      viewRoutes({ field_definitions: [{ key: 'greeting_name', label: 'Greeting name' }] }),
    );
    render(DraftMessageButton, { props: { enrollmentId: 'e1' }, ...withCrm(crm) });
    await fireEvent.click(screen.getByRole('button', { name: 'Draft email' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The template needs values that this lead does not have yet.');
    await waitFor(() => expect(alert.textContent).toContain('Missing: Greeting name, custom_key.'));
  });
});
