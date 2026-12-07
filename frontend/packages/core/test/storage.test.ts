import { describe, expect, it, vi } from 'vitest';
import { signCrawlFiles, type CrmClient } from '../src';

function storageClient(answers: { data: unknown; error: unknown }[]) {
  const createSignedUrls = vi.fn(async () => answers.shift() ?? { data: [], error: null });
  const refreshSession = vi.fn(async () => ({ error: null }));
  const client = {
    workspaceId: () => 'ws-1',
    supabase: { auth: { refreshSession }, storage: { from: () => ({ createSignedUrls }) } },
  } as unknown as CrmClient;
  return { client, createSignedUrls, refreshSession };
}

describe('signCrawlFiles', () => {
  it('signs only web URLs for the paths it got back', async () => {
    const { client } = storageClient([
      {
        data: [
          { path: 'a.jpg', signedUrl: 'http://api.test/storage/v1/object/sign/crawls/a.jpg?token=t', error: null },
          { path: 'b.jpg', signedUrl: 'javascript:alert(1)', error: null },
          { path: 'c.jpg', signedUrl: null, error: 'not found' },
        ],
        error: null,
      },
    ]);
    expect(await signCrawlFiles(client, ['a.jpg', 'b.jpg', 'c.jpg'])).toEqual({ 'a.jpg': 'http://api.test/storage/v1/object/sign/crawls/a.jpg?token=t' });
  });

  it('refreshes an expired token once and signs again', async () => {
    const { client, createSignedUrls, refreshSession } = storageClient([
      { data: null, error: { name: 'StorageApiError', message: 'jwt expired', status: 400 } },
      { data: [{ path: 'a.jpg', signedUrl: 'https://cdn.example/a.jpg', error: null }], error: null },
    ]);
    expect(await signCrawlFiles(client, ['a.jpg'])).toEqual({ 'a.jpg': 'https://cdn.example/a.jpg' });
    expect(refreshSession).toHaveBeenCalledOnce();
    expect(createSignedUrls).toHaveBeenCalledTimes(2);
  });

  it('asks nothing for no paths', async () => {
    const { client, createSignedUrls } = storageClient([]);
    expect(await signCrawlFiles(client, [])).toEqual({});
    expect(createSignedUrls).not.toHaveBeenCalled();
  });
});
