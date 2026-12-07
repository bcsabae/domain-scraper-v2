import { fireEvent, render, screen, waitFor } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { useLeadCursor, useReviewShortcuts, type ReviewKeys } from '@crm/vue';
import { mockCrm } from '../mockCrm';
import { viewRoutes, withCrm } from './fixtures';

function shortcutHost(actions: Record<string, () => void>, keys?: ReviewKeys, enabled = ref(true)) {
  return defineComponent({
    setup() {
      useReviewShortcuts(actions, keys, { enabled });
      return () => h('div', [h('input', { 'aria-label': 'Typing here' }), h('textarea', { 'aria-label': 'Notes' }), h('button', 'Plain button')]);
    },
  });
}

describe('review shortcuts', () => {
  it('runs Q / D / A / next by default and ignores typing in fields', async () => {
    const actions = { qualify: vi.fn(), disqualify: vi.fn(), alternative: vi.fn(), next: vi.fn() };
    render(shortcutHost(actions));
    await fireEvent.keyDown(window, { key: 'q' });
    await fireEvent.keyDown(window, { key: 'D' });
    await fireEvent.keyDown(window, { key: 'a' });
    await fireEvent.keyDown(window, { key: 'n' });
    expect([actions.qualify, actions.disqualify, actions.alternative, actions.next].map((f) => f.mock.calls.length)).toEqual([1, 1, 1, 1]);

    await fireEvent.keyDown(screen.getByLabelText('Typing here'), { key: 'q' });
    await fireEvent.keyDown(screen.getByLabelText('Notes'), { key: 'd' });
    expect(actions.qualify).toHaveBeenCalledTimes(1);
    expect(actions.disqualify).toHaveBeenCalledTimes(1);

    await fireEvent.keyDown(screen.getByRole('button', { name: 'Plain button' }), { key: 'q' });
    expect(actions.qualify).toHaveBeenCalledTimes(2);
  });

  it('ignores modifier keys, repeats and a disabled state', async () => {
    const qualify = vi.fn();
    const enabled = ref(true);
    render(shortcutHost({ qualify }, undefined, enabled));
    await fireEvent.keyDown(window, { key: 'q', ctrlKey: true });
    await fireEvent.keyDown(window, { key: 'q', metaKey: true });
    await fireEvent.keyDown(window, { key: 'q', repeat: true });
    enabled.value = false;
    await fireEvent.keyDown(window, { key: 'q' });
    expect(qualify).not.toHaveBeenCalled();
  });

  it('uses configured keys', async () => {
    const qualify = vi.fn();
    const next = vi.fn();
    render(shortcutHost({ qualify, next }, { qualify: 'y', disqualify: 'x', alternative: 'z', next: 'ArrowRight', previous: 'ArrowLeft' }));
    await fireEvent.keyDown(window, { key: 'q' });
    await fireEvent.keyDown(window, { key: 'y' });
    await fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(qualify).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('stops listening when unmounted', async () => {
    const qualify = vi.fn();
    const { unmount } = render(shortcutHost({ qualify }));
    unmount();
    await fireEvent.keyDown(window, { key: 'q' });
    expect(qualify).not.toHaveBeenCalled();
  });
});

describe('lead cursor', () => {
  const lead = (id: string) => ({ id, company_id: `co-${id}`, company_name: id.toUpperCase(), domain: null, stage_key: 'strong', stage_label: 'Strong' });

  async function mountCursor(rows: { current: ReturnType<typeof lead>[] }) {
    const urls: URL[] = [];
    const { crm } = await mockCrm(
      'member',
      undefined,
      viewRoutes({
        campaign_board: (url) => {
          urls.push(url);
          return rows.current;
        },
      }),
    );
    let cursor!: ReturnType<typeof useLeadCursor>;
    const Host = defineComponent({
      setup() {
        cursor = useLeadCursor({ campaignId: 'camp-1', filters: [{ column: 'stage_key', op: 'eq', value: 'strong' }] });
        return () => h('span', cursor.current.value?.id ?? 'none');
      },
    });
    render(Host, withCrm(crm));
    await waitFor(() => expect(cursor.current.value?.id).toBe('a'));
    return { cursor, urls };
  }

  it('reads the campaign leads in board order and steps through them', async () => {
    const rows = { current: [lead('a'), lead('b'), lead('c')] };
    const { cursor, urls } = await mountCursor(rows);
    expect(urls[0]?.searchParams.get('campaign_id')).toBe('eq.camp-1');
    expect(urls[0]?.searchParams.get('stage_key')).toBe('eq.strong');
    expect(urls[0]?.searchParams.get('order')).toBe('stage_position.asc,company_name.asc,id.asc');
    expect(cursor.hasPrevious.value).toBe(false);
    cursor.next();
    cursor.next();
    expect(cursor.current.value?.id).toBe('c');
    expect(cursor.hasNext.value).toBe(false);
    cursor.next();
    expect(cursor.current.value?.id).toBe('c');
    cursor.previous();
    expect(cursor.current.value?.id).toBe('b');
  });

  it('moves on after an outcome, whether the lead stays in the list or leaves it', async () => {
    const rows = { current: [lead('a'), lead('b'), lead('c')] };
    const { cursor } = await mountCursor(rows);
    cursor.afterOutcome('a');
    expect(cursor.current.value?.id).toBe('b');

    rows.current = [lead('a'), lead('c')];
    await cursor.refetch();
    await waitFor(() => expect(cursor.count.value).toBe(2));
    cursor.afterOutcome('b');
    expect(cursor.current.value?.id).toBe('c');
  });
});
