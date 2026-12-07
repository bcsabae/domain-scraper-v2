import { fireEvent, render, screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { useNotices } from '@crm/vue';
import { NoticeHost } from '../src';
import { mockCrm } from './mockCrm';

async function setup() {
  const { crm } = await mockCrm('member');
  let notices!: ReturnType<typeof useNotices>;
  const Host = defineComponent({
    setup() {
      notices = useNotices();
      return () => h(NoticeHost);
    },
  });
  render(Host, { global: { plugins: [crm] } });
  return () => notices;
}

describe('notices', () => {
  it('shows a notice and runs its action once', async () => {
    const notices = await setup();
    const undo = vi.fn();
    notices().show({ text: 'Moved 2 leads.', action: { label: 'Undo', run: undo } });
    expect(await screen.findByText('Moved 2 leads.')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(undo).toHaveBeenCalledOnce();
    expect(screen.queryByText('Moved 2 leads.')).toBeNull();
  });

  it('fades out by itself and can be dismissed', async () => {
    vi.useFakeTimers();
    try {
      const notices = await setup();
      notices().show({ text: 'Saved.', timeoutMs: 1000 });
      notices().show({ text: 'Could not save.', tone: 'danger', timeoutMs: 0 });
      await vi.advanceTimersByTimeAsync(0);
      expect(screen.getByText('Saved.')).toBeTruthy();
      expect(screen.getByRole('alert').textContent).toContain('Could not save.');
      await vi.advanceTimersByTimeAsync(1100);
      expect(screen.queryByText('Saved.')).toBeNull();
      await fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
      expect(screen.queryByText('Could not save.')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
