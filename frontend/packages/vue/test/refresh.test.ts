import { QueryClient, QueryObserver } from '@tanstack/vue-query';
import { describe, expect, it } from 'vitest';
import { scopedKey } from '../src/keys';
import { refreshViews } from '../src/refresh';

describe('refreshViews', () => {
  it('reloads a list whose first load was still running when the data changed', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30000 } } });
    let serverRows = ['old'];
    let calls = 0;
    const queryKey = scopedKey('user/ws', ['view', 'inbox', {}]);
    const observer = new QueryObserver(queryClient, {
      queryKey,
      meta: { views: ['inbox'] },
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

  it('refreshes a custom read that lists the view, and leaves other reads alone', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30000 } } });
    let custom = 0;
    let other = 0;
    const watching = new QueryObserver(queryClient, { queryKey: scopedKey('user/ws', ['signed', 'a']), meta: { views: ['crawl_runs'] }, queryFn: async () => ++custom });
    const unrelated = new QueryObserver(queryClient, { queryKey: scopedKey('user/ws', ['view', 'inbox', {}]), meta: { views: ['inbox'] }, queryFn: async () => ++other });
    const stops = [watching.subscribe(() => {}), unrelated.subscribe(() => {})];
    await expect.poll(() => custom).toBe(1);
    await expect.poll(() => other).toBe(1);
    await refreshViews(queryClient, 'user/ws', ['crawl_runs']);
    await expect.poll(() => custom).toBe(2);
    expect(other).toBe(1);
    for (const stop of stops) stop();
  });
});
