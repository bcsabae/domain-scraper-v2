import { QueryClient, QueryObserver } from '@tanstack/vue-query';
import { describe, expect, it } from 'vitest';
import { refreshViews, viewQueryKey } from '../src';

describe('refreshViews', () => {
  it('reloads a list whose first load was still running when the data changed', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30000 } } });
    let serverRows = ['old'];
    let calls = 0;
    const queryKey = viewQueryKey('user/ws', 'inbox', {});
    const observer = new QueryObserver(queryClient, {
      queryKey,
      queryFn: async () => {
        calls += 1;
        const snapshot = [...serverRows];
        await new Promise((resolve) => setTimeout(resolve, 20));
        return snapshot;
      },
    });
    const stop = observer.subscribe(() => {});
    await new Promise((resolve) => setTimeout(resolve, 5));
    serverRows = ['old', 'new'];
    await refreshViews(queryClient, 'user/ws', ['inbox']);
    await expect.poll(() => queryClient.getQueryData(queryKey)).toEqual(['old', 'new']);
    expect(calls).toBe(2);
    stop();
  });
});
