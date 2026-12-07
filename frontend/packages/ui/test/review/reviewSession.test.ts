import { fireEvent, render, waitFor } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { defineComponent, h } from 'vue';
import { useReviewSession } from '@crm/vue';
import { mockCrm, type Answering } from '../mockCrm';
import { campaign, CAMPAIGN_ID } from '../leads/fixtures';
import { withCrm } from './fixtures';

const lead = (id: string) => ({ id, company_id: `co-${id}`, company_name: id.toUpperCase(), domain: null, stage_key: 'strong', stage_label: 'Strong' });

function api(rows: { current: ReturnType<typeof lead>[] }, total?: number): Answering {
  return ({ name }) => {
    if (name === 'campaigns') return { body: [campaign({ outcome_reasons: { disqualified: { required: true } } })] };
    if (name === 'campaign_board') return { body: rows.current, ...(total === undefined ? {} : { total }) };
    return undefined;
  };
}

async function mountSession(rows: { current: ReturnType<typeof lead>[] }, options: { dirty?: boolean; total?: number } = {}) {
  const { crm, calls } = await mockCrm(
    'member',
    (call) => {
      rows.current = rows.current.filter((row) => row.id !== call.body.p_enrollment_id);
      return undefined;
    },
    api(rows, options.total),
  );
  let session!: ReturnType<typeof useReviewSession>;
  const Host = defineComponent({
    setup() {
      session = useReviewSession({
        campaignId: CAMPAIGN_ID,
        outcomes: { qualify: 'qualified', disqualify: 'disqualified' },
        unsaved: { hasChanges: () => options.dirty ?? false, save: async () => true, discard: () => undefined },
      });
      return () => h('span', session.lead.value?.id ?? 'none');
    },
  });
  render(Host, withCrm(crm));
  await waitFor(() => expect(session.lead.value?.id).toBe('a'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { session, calls };
}

describe('useReviewSession', () => {
  it('moves the current lead to the configured stage on Q and goes on to the next one', async () => {
    const { session, calls } = await mountSession({ current: [lead('a'), lead('b')] });
    await fireEvent.keyDown(window, { key: 'q' });
    await waitFor(() => expect(calls).toEqual([{ name: 'move_stage', body: { p_enrollment_id: 'a', p_stage_key: 'qualified' } }]));
    await waitFor(() => expect(session.lead.value?.id).toBe('b'));
  });

  it('asks the campaign reason on D, moves after the answer, and blocks shortcuts while asking', async () => {
    const { session, calls } = await mountSession({ current: [lead('a'), lead('b')] });
    await fireEvent.keyDown(window, { key: 'd' });
    await waitFor(() => expect(session.stageMove.asking.value?.stageKey).toBe('disqualified'));
    await fireEvent.keyDown(window, { key: 'q' });
    expect(calls).toEqual([]);
    await session.stageMove.answer('Too small');
    await waitFor(() => expect(calls).toEqual([{ name: 'move_stage', body: { p_enrollment_id: 'a', p_stage_key: 'disqualified', p_reason: 'Too small' } }]));
    await waitFor(() => expect(session.lead.value?.id).toBe('b'));
  });

  it('stays on the lead when the reason is cancelled', async () => {
    const { session, calls } = await mountSession({ current: [lead('a'), lead('b')] });
    await fireEvent.keyDown(window, { key: 'd' });
    await waitFor(() => expect(session.stageMove.asking.value).not.toBeNull());
    session.stageMove.cancel();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toEqual([]);
    expect(session.lead.value?.id).toBe('a');
  });

  it('asks about unsaved edits before deciding, and does nothing for an outcome it has no stage for', async () => {
    const { session, calls } = await mountSession({ current: [lead('a'), lead('b')] }, { dirty: true });
    await fireEvent.keyDown(window, { key: 'a' });
    expect(session.unsaved.open.value).toBe(false);
    await fireEvent.keyDown(window, { key: 'q' });
    expect(session.unsaved.open.value).toBe(true);
    expect(calls).toEqual([]);
  });

  it('says when the review list is cut at the read limit', async () => {
    const { session } = await mountSession({ current: [lead('a'), lead('b')] }, { total: 1500 });
    await waitFor(() => expect(session.cursor.truncated.value).toBe(true));
    expect(session.cursor.total.value).toBe(1500);
  });
});
