import { fireEvent, render, screen, waitFor, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { DraftMessageButton, MessageReview, MessageView, ScheduleForm, SendChoices } from '../../src';
import { mockCrm, type RpcHandler } from '../mockCrm';
import { findNotice, renderWithNotices } from './withNotices';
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
  template_id: null,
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
    const article = await screen.findByRole('article', { name: 'Message' });
    expect(await within(article).findByText('Subject m1')).toBeTruthy();
    expect(article.querySelector('b')).toBeNull();
    expect(within(article).getByText(/<b>Hello<\/b>/)).toBeTruthy();
    expect(within(article).getByText(/cannot be edited here/)).toBeTruthy();

    await fireEvent.click(screen.getByRole('tab', { name: /^Approved and scheduled/ }));
    expect(await within(await screen.findByRole('listbox', { name: 'Messages: queued' })).findByText('Company m3')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Send now' })).toBeTruthy();

    await fireEvent.click(screen.getByRole('tab', { name: /^Replies/ }));
    expect(await within(await screen.findByRole('listbox', { name: 'Messages: replies' })).findByText('Company m4')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Send choices' })).toBeNull());
  });

  it('shows a count on every state tab', async () => {
    const all = [
      message('m1', 'draft'),
      message('m2', 'draft', { step_id: 's2' }),
      message('m3', 'scheduled', { scheduled_at: '2026-12-09T08:30:00Z' }),
      message('m4', 'received', { direction: 'in' }),
    ];
    const rows = inbox(all) as (url: URL) => readonly unknown[];
    const { crm } = await mockCrm('member', undefined, (call) =>
      call.name === 'inbox' ? { body: rows(call.url), total: rows(call.url).length } : viewRoutes({ sequence_steps: steps })(call),
    );
    render(MessageReview, { props: { campaignId: 'camp-1' }, ...withCrm(crm) });
    const tabCount = (name: string) => screen.getByRole('tab', { name: new RegExp(`^${name}`) }).textContent?.replace(name, '').trim();
    await waitFor(() => expect(tabCount('Replies')).toBe('1'));
    expect(tabCount('Follow-ups due')).toBe('1');
    expect(tabCount('Approved and scheduled')).toBe('1');
    expect(tabCount('Sent')).toBe('0');
    expect(tabCount('Failed')).toBe('0');
  });

  it('hides the message pane while the list is empty, and shows the error state', async () => {
    const { crm } = await setup([message('m1', 'draft')]);
    render(MessageReview, { props: { campaignId: 'camp-1' }, ...withCrm(crm) });
    expect(await screen.findByRole('article', { name: 'Message' })).toBeTruthy();
    await fireEvent.click(screen.getByRole('tab', { name: /^Failed/ }));
    expect(await screen.findByText('No failed or cancelled emails.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('article', { name: 'Message' })).toBeNull());

    const failing = await mockCrm('member', undefined, viewRoutes({ inbox: viewFailure(), sequence_steps: steps }));
    render(MessageReview, { props: { campaignId: 'camp-1' }, ...withCrm(failing.crm) });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('SendChoices', () => {
  const out = (id: string, status: string, extra: Record<string, unknown> = {}) => ({ id, status, direction: 'out', to_email: 'a@b.example', campaign_id: null, scheduled_at: null, ...extra });
  const now = () => new Date('2026-12-07T10:00:00Z');
  const groupLabels = () => within(screen.getByRole('group', { name: 'Send choices' })).getAllByRole('button').map((b) => b.textContent?.trim());
  const menuLabels = async () => {
    await fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const menu = await screen.findByRole('dialog', { name: 'More' });
    return within(menu).getAllByRole('button').map((b) => b.textContent?.trim());
  };
  async function chooseMore(name: string) {
    await fireEvent.click(screen.getByRole('button', { name: 'More' }));
    await fireEvent.click(within(await screen.findByRole('dialog', { name: 'More' })).getByRole('button', { name }));
  }

  it.each([
    ['draft', ['Approve', 'More', 'Send now'], ['Create Gmail draft', 'I sent it myself', 'Schedule…']],
    ['approved', ['More', 'Send now'], ['Create Gmail draft', 'I sent it myself', 'Schedule…']],
    ['scheduled', ['More', 'Send now'], ['Create Gmail draft', 'I sent it myself', 'Schedule…', 'Unschedule']],
  ])('lays out the choices for a %s message: Approve first, Send now apart, the rest under More', async (status, buttons, menu) => {
    const { crm } = await mockCrm('member');
    render(SendChoices, { props: { message: out('m1', status) }, ...withCrm(crm) });
    expect(groupLabels()).toEqual(buttons);
    if (buttons.includes('Approve')) expect(screen.getByRole('button', { name: 'Approve' }).className).toContain('bg-primary');
    for (const name of ['More', 'Send now']) expect(screen.getByRole('button', { name }).className).not.toContain('bg-primary');
    expect(await menuLabels()).toEqual(menu);
    expect(screen.getByText(/edit it in Gmail and send it there/)).toBeTruthy();
  });

  it('offers nothing for a reply', async () => {
    const { crm } = await mockCrm('member');
    render(SendChoices, { props: { message: out('m1', 'received', { direction: 'in' }) }, ...withCrm(crm) });
    expect(screen.queryByRole('group', { name: 'Send choices' })).toBeNull();
  });

  it('does not offer Create Gmail draft under More when Approve already creates one', async () => {
    const { crm } = await mockCrm('member', undefined, viewRoutes({ campaigns: [{ id: 'camp-1', default_send_mode: 'draft_only', settings: {} }] }));
    renderWithNotices(SendChoices, { message: out('m1', 'draft', { campaign_id: 'camp-1' }) }, crm);
    await screen.findByRole('button', { name: 'Approve: Gmail draft' });
    await fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const menu = await screen.findByRole('dialog', { name: 'More' });
    expect(within(menu).queryByRole('button', { name: 'Create Gmail draft' })).toBeNull();
    expect(within(menu).getByRole('button', { name: 'I sent it myself' })).toBeTruthy();
  });

  it('names Approve after a draft-only campaign, approves right away and says so', async () => {
    const { crm, calls } = await mockCrm('member', undefined, viewRoutes({ campaigns: [{ id: 'camp-1', default_send_mode: 'draft_only', settings: {} }] }));
    const { emitted } = renderWithNotices(SendChoices, { message: out('m1', 'draft', { campaign_id: 'camp-1' }) }, crm);
    await fireEvent.click(await screen.findByRole('button', { name: 'Approve: Gmail draft' }));
    await waitFor(() => expect(calls).toEqual([{ name: 'approve_message', body: { p_message_id: 'm1' } }]));
    expect(await screen.findByText('Gmail draft created for a@b.example.')).toBeTruthy();
    await waitFor(() => expect(emitted.onDone).toHaveLength(1));
  });

  it('confirms Approve when the campaign sends by itself, and offers to unschedule it', async () => {
    const { crm, calls } = await mockCrm(
      'member',
      undefined,
      viewRoutes({ campaigns: [{ id: 'camp-1', default_send_mode: 'scheduled', settings: { send_delay_minutes: 30 } }] }),
    );
    renderWithNotices(SendChoices, { message: out('m1', 'draft', { campaign_id: 'camp-1' }) }, crm);
    await fireEvent.click(await screen.findByRole('button', { name: 'Approve: send in 30 min' }));
    expect(await screen.findByText('It goes out to a@b.example in 30 minutes. You can unschedule it until then.')).toBeTruthy();
    expect(calls).toEqual([]);
    const confirm = screen.getAllByRole('button', { name: 'Approve: send in 30 min' });
    await fireEvent.click(confirm[confirm.length - 1] as HTMLElement);
    await waitFor(() => expect(calls).toEqual([{ name: 'approve_message', body: { p_message_id: 'm1' } }]));
    const notice = await findNotice('Approved. It goes out to a@b.example in 30 minutes.');
    await fireEvent.click(notice.action('Unschedule'));
    await waitFor(() => expect(calls.map((c) => c.name)).toEqual(['approve_message', 'unschedule_message']));
    expect(calls[1]?.body).toEqual({ p_message_id: 'm1' });
    expect(await screen.findByText('Unscheduled. The email stays approved.')).toBeTruthy();
  });

  it('confirms Approve while the campaign is not known yet', async () => {
    const { crm, calls } = await mockCrm('member', undefined, viewRoutes({ campaigns: [] }));
    render(SendChoices, { props: { message: out('m1', 'draft', { campaign_id: 'camp-1' }) }, ...withCrm(crm) });
    await fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(await screen.findByText("Depending on the campaign's send mode, approving may send it to a@b.example right away.")).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it('creates a Gmail draft from More right away and says so', async () => {
    const { crm, calls } = await mockCrm('member');
    renderWithNotices(SendChoices, { message: out('m1', 'scheduled') }, crm);
    await chooseMore('Create Gmail draft');
    await waitFor(() => expect(calls).toEqual([{ name: 'create_gmail_draft', body: { p_message_id: 'm1' } }]));
    const notice = await findNotice('Gmail draft created for a@b.example.');
    expect(within(notice.element).queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('locks every choice while one is running', async () => {
    let release!: () => void;
    const { crm, calls } = await mockCrm('member', () => new Promise((resolve) => (release = () => resolve({ status: 204, body: undefined }))));
    render(SendChoices, { props: { message: out('m1', 'draft') }, ...withCrm(crm) });
    await chooseMore('Create Gmail draft');
    await waitFor(() => expect(calls).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'More' })).toBeNull());
    for (const name of ['Approve', 'More', 'Send now']) {
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    expect(screen.getByRole('button', { name: 'More' }).getAttribute('aria-busy')).toBe('true');
    await fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    release();
    await waitFor(() => expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(false));
    expect(calls.map((c) => c.name)).toEqual(['create_gmail_draft']);
  });

  it('always asks before sending now, naming the recipient, and before marking as sent', async () => {
    const { crm, calls } = await mockCrm('member');
    renderWithNotices(SendChoices, { message: out('m1', 'approved') }, crm);
    await fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    expect(calls).toEqual([]);
    expect(await screen.findByText('It goes out to a@b.example right away.')).toBeTruthy();
    const confirm = screen.getAllByRole('button', { name: 'Send now' });
    await fireEvent.click(confirm[confirm.length - 1] as HTMLElement);
    await waitFor(() => expect(calls).toEqual([{ name: 'send_now', body: { p_message_id: 'm1' } }]));
    expect(await screen.findByText('Sending to a@b.example now.')).toBeTruthy();

    await chooseMore('I sent it myself');
    await fireEvent.click(await screen.findByRole('button', { name: 'Mark as sent' }));
    await waitFor(() => expect(calls.map((c) => c.name)).toEqual(['send_now', 'mark_sent']));
    expect(await screen.findByText('Marked as sent to a@b.example.')).toBeTruthy();
  });

  it('unschedules a scheduled message and can put it back at its old time', async () => {
    const { crm, calls } = await mockCrm('member');
    renderWithNotices(SendChoices, { message: out('m3', 'scheduled', { scheduled_at: '2026-12-09T08:30:00Z' }), now }, crm);
    await chooseMore('Unschedule');
    await waitFor(() => expect(calls).toEqual([{ name: 'unschedule_message', body: { p_message_id: 'm3' } }]));
    const notice = await findNotice('Unscheduled. The email stays approved.');
    await fireEvent.click(notice.action('Undo'));
    await waitFor(() => expect(calls[1]).toEqual({ name: 'schedule_message', body: { p_message_id: 'm3', p_send_at: '2026-12-09T08:30:00Z' } }));
    expect(await screen.findByText(/^Scheduled for /)).toBeTruthy();
  });

  it('offers no undo for an unschedule whose old time has passed', async () => {
    const { crm } = await mockCrm('member');
    renderWithNotices(SendChoices, { message: out('m3', 'scheduled', { scheduled_at: '2026-12-01T08:30:00Z' }), now }, crm);
    await chooseMore('Unschedule');
    const notice = await findNotice('Unscheduled. The email stays approved.');
    expect(within(notice.element).queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('shows a refused send', async () => {
    const { crm } = await mockCrm('member', () => ({ status: 400, body: { code: '22023', message: 'recipient_suppressed', details: '' } }));
    render(SendChoices, { props: { message: out('m1', 'draft') }, ...withCrm(crm) });
    await chooseMore('Create Gmail draft');
    expect((await screen.findByRole('alert')).textContent).toBe('This recipient is on the do-not-contact list.');
  });

  it('schedules from the dialog, says when, and can unschedule again', async () => {
    const { crm, calls } = await mockCrm('member');
    renderWithNotices(SendChoices, { message: out('m1', 'draft'), now: () => new Date(2026, 11, 7, 10, 0) }, crm);
    await chooseMore('Schedule…');
    expect(await screen.findByText('Schedule this email')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Schedule' }));
    const sendAt = new Date(2026, 11, 8, 9, 0).toISOString();
    await waitFor(() => expect(calls).toEqual([{ name: 'schedule_message', body: { p_message_id: 'm1', p_send_at: sendAt } }]));
    const notice = await findNotice(/^Scheduled for /);
    await waitFor(() => expect(screen.queryByText('Schedule this email')).toBeNull());
    await fireEvent.click(notice.action('Unschedule'));
    await waitFor(() => expect(calls[1]).toEqual({ name: 'unschedule_message', body: { p_message_id: 'm1' } }));
  });

  it('puts a rescheduled message back at its old time on undo', async () => {
    const { crm, calls } = await mockCrm('member');
    renderWithNotices(SendChoices, { message: out('m3', 'scheduled', { scheduled_at: '2026-12-09T08:30:00Z' }), now }, crm);
    await chooseMore('Schedule…');
    await fireEvent.click(await screen.findByRole('button', { name: 'Schedule' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    const notice = await findNotice(/^Scheduled for /);
    await fireEvent.click(notice.action('Undo'));
    await waitFor(() => expect(calls[1]).toEqual({ name: 'schedule_message', body: { p_message_id: 'm3', p_send_at: '2026-12-09T08:30:00Z' } }));
  });

  it('shows why an undo failed', async () => {
    const { crm } = await mockCrm('member', ({ name }) =>
      name === 'schedule_message' ? { status: 400, body: { code: '22023', message: 'send_at_in_past', details: '' } } : undefined,
    );
    renderWithNotices(SendChoices, { message: out('m3', 'scheduled', { scheduled_at: '2026-12-09T08:30:00Z' }), now }, crm);
    await chooseMore('Unschedule');
    await fireEvent.click((await findNotice('Unscheduled. The email stays approved.')).action('Undo'));
    expect((await screen.findByRole('alert')).textContent).toContain('Choose a time in the future.');
  });
});

describe('ScheduleForm', () => {
  const now = () => new Date(2026, 11, 7, 10, 0);
  const submit = () => screen.getByRole('button', { name: 'Schedule' }) as HTMLButtonElement;

  it('starts at the next working day at 09:00 and names the time zone', async () => {
    const { crm } = await mockCrm('member');
    render(ScheduleForm, { props: { messageId: 'm1', now: () => new Date(2026, 11, 11, 16, 0) }, ...withCrm(crm) });
    expect((screen.getByLabelText(/Send at/) as HTMLInputElement).value).toBe('2026-12-14T09:00');
    expect(screen.getByText(`Your local time (${new Intl.DateTimeFormat().resolvedOptions().timeZone}).`)).toBeTruthy();
    expect(submit().disabled).toBe(false);
  });

  it('keeps Schedule disabled until a valid future time is set, without calling the API', async () => {
    const { crm, calls } = await mockCrm('member');
    render(ScheduleForm, { props: { messageId: 'm1', now }, ...withCrm(crm) });
    await fireEvent.update(screen.getByLabelText(/Send at/), '');
    expect((await screen.findByRole('alert')).textContent).toBe('Choose a date and time.');
    expect(submit().disabled).toBe(true);
    await fireEvent.update(screen.getByLabelText(/Send at/), '2026-12-07T09:00');
    expect((await screen.findByRole('alert')).textContent).toBe('Choose a time in the future.');
    expect(submit().disabled).toBe(true);
    await fireEvent.submit(submit().closest('form') as HTMLFormElement);
    expect(calls).toEqual([]);
    await fireEvent.update(screen.getByLabelText(/Send at/), '2026-12-07T11:00');
    await waitFor(() => expect(submit().disabled).toBe(false));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('schedules a future time as an ISO timestamp', async () => {
    const { crm, calls } = await mockCrm('member');
    const { emitted } = render(ScheduleForm, { props: { messageId: 'm1', now }, ...withCrm(crm) });
    await fireEvent.update(screen.getByLabelText(/Send at/), '2026-12-08T08:30');
    await fireEvent.click(submit());
    const sendAt = new Date(2026, 11, 8, 8, 30).toISOString();
    await waitFor(() => expect(calls).toEqual([{ name: 'schedule_message', body: { p_message_id: 'm1', p_send_at: sendAt } }]));
    await waitFor(() => expect(emitted('scheduled')).toEqual([[sendAt]]));
  });

  it('shows the server refusal', async () => {
    const { crm } = await mockCrm('member', () => ({ status: 400, body: { code: '22023', message: 'send_at_in_past', details: '' } }));
    render(ScheduleForm, { props: { messageId: 'm1', now }, ...withCrm(crm) });
    await fireEvent.click(submit());
    expect((await screen.findByRole('alert')).textContent).toBe('Choose a time in the future.');
  });
});

describe('MessageView', () => {
  it('names the template version the draft came from', async () => {
    const { crm } = await setup([message('m1', 'draft', { template_id: 't1' })], undefined, {
      templates: [{ id: 't1', key: 'first_touch', version: 2, subject: 's', body: 'b', channel: 'email', active: true }],
    });
    render(MessageView, { props: { messageId: 'm1' }, ...withCrm(crm) });
    const article = await screen.findByRole('article', { name: 'Message' });
    expect(await within(article).findByText('first_touch v2')).toBeTruthy();
    expect(within(article).getByText('Template')).toBeTruthy();
  });

  it('leaves the template out for a message without one', async () => {
    const { crm } = await setup([message('m1', 'received', { direction: 'in', template_id: null })]);
    render(MessageView, { props: { messageId: 'm1' }, ...withCrm(crm) });
    expect(await screen.findByText('Subject m1')).toBeTruthy();
    expect(screen.queryByText('Template')).toBeNull();
  });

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
    const { emitted } = renderWithNotices(DraftMessageButton, { enrollmentId: 'e1' }, crm);
    await fireEvent.click(screen.getByRole('button', { name: 'Draft email' }));
    await waitFor(() => expect(calls).toEqual([{ name: 'draft_message', body: { p_enrollment_id: 'e1' } }]));
    await waitFor(() => expect(emitted.onDrafted).toEqual([['msg-1']]));
    expect(await screen.findByText('Draft ready for review under Drafts.')).toBeTruthy();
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
