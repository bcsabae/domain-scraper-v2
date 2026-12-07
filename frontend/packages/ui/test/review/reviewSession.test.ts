import { fireEvent, render, waitFor } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { defineComponent, h } from 'vue';
import { useReviewSession, type ReviewScope } from '@crm/vue';
import { mockCrm, type ApiCall } from '../mockCrm';
import { CAMPAIGN_ID } from '../leads/fixtures';
import { removeMoved, sessionApi, sessionLead, withCrm, type Rows } from './fixtures';

interface MountOptions {
  readonly dirty?: boolean;
  readonly total?: number;
  readonly scope?: ReviewScope;
  readonly requiresContact?: readonly string[];
}

async function mountSession(rows: Rows, options: MountOptions = {}) {
  const { crm, calls, log } = await mockCrm('member', removeMoved(rows), sessionApi(rows, options.total));
  let session!: ReturnType<typeof useReviewSession>;
  const Host = defineComponent({
    setup() {
      session = useReviewSession({
        campaignId: CAMPAIGN_ID,
        outcomes: { qualify: 'qualified', disqualify: 'disqualified' },
        unsaved: { hasChanges: () => options.dirty ?? false, save: async () => true, discard: () => undefined },
        ...(options.scope ? { scope: options.scope } : {}),
        ...(options.requiresContact ? { requiresContact: options.requiresContact } : {}),
      });
      return () => h('span', session.lead.value?.id ?? 'none');
    },
  });
  render(Host, withCrm(crm));
  await waitFor(() => expect(session.lead.value?.id).toBe('a'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { session, calls, log };
}

const boardReads = (log: readonly ApiCall[]) => log.filter((call) => call.kind === 'view' && call.name === 'campaign_board');

describe('useReviewSession', () => {
  it('moves the current lead to the configured stage on Q and goes on to the next one', async () => {
    const { session, calls } = await mountSession({ current: [sessionLead('a'), sessionLead('b')] });
    await fireEvent.keyDown(window, { key: 'q' });
    await waitFor(() => expect(calls).toEqual([{ name: 'move_stage', body: { p_enrollment_id: 'a', p_stage_key: 'qualified' } }]));
    await waitFor(() => expect(session.lead.value?.id).toBe('b'));
  });

  it('asks the campaign reason on D, moves after the answer, and blocks shortcuts while asking', async () => {
    const { session, calls } = await mountSession({ current: [sessionLead('a'), sessionLead('b')] });
    await fireEvent.keyDown(window, { key: 'd' });
    await waitFor(() => expect(session.stageMove.asking.value?.stageKey).toBe('disqualified'));
    await fireEvent.keyDown(window, { key: 'q' });
    expect(calls).toEqual([]);
    await session.stageMove.answer('Too small');
    await waitFor(() => expect(calls).toEqual([{ name: 'move_stage', body: { p_enrollment_id: 'a', p_stage_key: 'disqualified', p_reason: 'Too small' } }]));
    await waitFor(() => expect(session.lead.value?.id).toBe('b'));
  });

  it('stays on the lead when the reason is cancelled', async () => {
    const { session, calls } = await mountSession({ current: [sessionLead('a'), sessionLead('b')] });
    await fireEvent.keyDown(window, { key: 'd' });
    await waitFor(() => expect(session.stageMove.asking.value).not.toBeNull());
    session.stageMove.cancel();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toEqual([]);
    expect(session.lead.value?.id).toBe('a');
    expect(session.lastDecision.value).toBeNull();
  });

  it('asks about unsaved edits before deciding, and does nothing for an outcome it has no stage for', async () => {
    const { session, calls } = await mountSession({ current: [sessionLead('a'), sessionLead('b')] }, { dirty: true });
    await fireEvent.keyDown(window, { key: 'a' });
    expect(session.unsaved.open.value).toBe(false);
    await fireEvent.keyDown(window, { key: 'q' });
    expect(session.unsaved.open.value).toBe(true);
    expect(calls).toEqual([]);
  });

  it('says when the review list is cut at the read limit', async () => {
    const { session } = await mountSession({ current: [sessionLead('a'), sessionLead('b')] }, { total: 1500 });
    await waitFor(() => expect(session.cursor.truncated.value).toBe(true));
    expect(session.cursor.total.value).toBe(1500);
  });

  it('reviews only the triage stages by default, once the pipeline is known', async () => {
    const { log } = await mountSession({ current: [sessionLead('a')] });
    const reads = boardReads(log);
    expect(reads.length).toBeGreaterThan(0);
    for (const read of reads) expect(read.url.searchParams.get('stage_id')).toBe('in.(stage-new,stage-strong,stage-needs_check,stage-dead)');
  });

  it('reviews every stage when the scope is all', async () => {
    const { log } = await mountSession({ current: [sessionLead('a')] }, { scope: 'all' });
    expect(boardReads(log).every((read) => !read.url.searchParams.has('stage_id'))).toBe(true);
  });

  it('blocks an outcome that needs a contact while the lead has none, and lets other outcomes through', async () => {
    const { session, calls } = await mountSession({ current: [sessionLead('a', { contact_id: null }), sessionLead('b')] }, { requiresContact: ['qualified'] });
    await fireEvent.keyDown(window, { key: 'q' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toEqual([]);
    expect(session.contactMissing.value).toMatchObject({ stageKey: 'qualified', lead: { id: 'a' }, stage: { label: 'Qualified' } });
    expect(session.lead.value?.id).toBe('a');
    await fireEvent.keyDown(window, { key: 'd' });
    await waitFor(() => expect(session.stageMove.asking.value?.stageKey).toBe('disqualified'));
  });

  it('lets an outcome that needs a contact through once the lead has one', async () => {
    const { session, calls } = await mountSession({ current: [sessionLead('a'), sessionLead('b')] }, { requiresContact: ['qualified'] });
    await fireEvent.keyDown(window, { key: 'q' });
    await waitFor(() => expect(calls).toEqual([{ name: 'move_stage', body: { p_enrollment_id: 'a', p_stage_key: 'qualified' } }]));
    expect(session.contactMissing.value).toBeNull();
  });

  it('records the decision and undoes it to the previous stage and reason without moving the cursor back', async () => {
    const rows = { current: [sessionLead('a', { stage_key: 'needs_check', stage_label: 'Needs check', outcome_reason: 'No tax number' }), sessionLead('b')] };
    const { session, calls } = await mountSession(rows);
    await fireEvent.keyDown(window, { key: 'q' });
    await waitFor(() => expect(session.lastDecision.value).not.toBeNull());
    expect(session.lead.value?.id).toBe('b');
    const decision = session.lastDecision.value;
    expect(decision).toMatchObject({ stageKey: 'qualified', stage: { label: 'Qualified' }, lead: { id: 'a', stage_label: 'Needs check' } });
    expect(await decision?.undo?.()).toBe(true);
    expect(calls.at(-1)).toEqual({ name: 'move_stage', body: { p_enrollment_id: 'a', p_stage_key: 'needs_check', p_reason: 'No tax number' } });
    expect(session.lead.value?.id).toBe('b');
  });
});
