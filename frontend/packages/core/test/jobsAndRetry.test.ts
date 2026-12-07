import { describe, expect, it, vi } from 'vitest';
import { isJobFailed, isJobFinished, type CrmClient } from '../src';
import { withAuthRetry } from '../src/authRetry';

describe('job states', () => {
  it.each([
    ['queued', false, false],
    ['running', false, false],
    ['done', true, false],
    ['failed', true, true],
    ['dead', true, true],
    ['cancelled', true, false],
  ])('%s: finished %s, failed %s', (status, finished, failed) => {
    expect(isJobFinished({ status })).toBe(finished);
    expect(isJobFailed({ status })).toBe(failed);
  });
});

describe('withAuthRetry', () => {
  const clientWith = (refreshError: unknown) => {
    const refreshSession = vi.fn(async () => ({ error: refreshError }));
    return { client: { workspaceId: () => null, supabase: { auth: { refreshSession } } } as unknown as CrmClient, refreshSession };
  };
  const expired = { code: 'PGRST303', message: 'JWT expired' };

  it('refreshes the token once and retries an expired call', async () => {
    const { client, refreshSession } = clientWith(null);
    const run = vi.fn().mockRejectedValueOnce(expired).mockResolvedValueOnce('ok');
    await expect(withAuthRetry(client, run)).resolves.toBe('ok');
    expect(refreshSession).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('gives up when the refresh fails', async () => {
    const { client } = clientWith({ message: 'refresh_token_not_found' });
    const run = vi.fn().mockRejectedValue(expired);
    await expect(withAuthRetry(client, run)).rejects.toMatchObject({ kind: 'auth', code: 'PGRST303' });
    expect(run).toHaveBeenCalledOnce();
  });

  it('reports a network failure during the refresh as a network error, not as signed out', async () => {
    const { client } = clientWith({ name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' });
    const run = vi.fn().mockRejectedValue(expired);
    await expect(withAuthRetry(client, run)).rejects.toMatchObject({ kind: 'network' });
  });

  it('refreshes only once when one retrying call wraps another', async () => {
    const { client, refreshSession } = clientWith(null);
    const inner = vi.fn().mockRejectedValue(expired);
    await expect(withAuthRetry(client, () => withAuthRetry(client, inner))).rejects.toMatchObject({ code: 'PGRST303' });
    expect(refreshSession).toHaveBeenCalledOnce();
    expect(inner).toHaveBeenCalledTimes(2);
  });

  it('does not retry other errors', async () => {
    const { client, refreshSession } = clientWith(null);
    const run = vi.fn().mockRejectedValue({ code: '22023', message: 'no_recipient' });
    await expect(withAuthRetry(client, run)).rejects.toMatchObject({ reason: 'no_recipient' });
    expect(refreshSession).not.toHaveBeenCalled();
  });
});

describe('withAuthRetry and the workspace', () => {
  it('passes the workspace captured at the start to the call and its retry', async () => {
    let workspace: string | null = 'ws-a';
    const refreshSession = vi.fn(async () => ({ error: null }));
    const client = { workspaceId: () => workspace, supabase: { auth: { refreshSession } } } as unknown as CrmClient;
    const seen: (string | null)[] = [];
    const run = vi.fn(async (ws: string | null) => {
      seen.push(ws);
      if (seen.length === 1) throw { code: 'PGRST303', message: 'JWT expired' };
      return 'ok';
    });
    await expect(withAuthRetry(client, run)).resolves.toBe('ok');
    expect(seen).toEqual(['ws-a', 'ws-a']);
    workspace = 'ws-a';
  });

  it('refuses the retry when the workspace changed during the token refresh', async () => {
    let workspace: string | null = 'ws-a';
    const refreshSession = vi.fn(async () => {
      workspace = 'ws-b';
      return { error: null };
    });
    const client = { workspaceId: () => workspace, supabase: { auth: { refreshSession } } } as unknown as CrmClient;
    const run = vi.fn().mockRejectedValueOnce({ code: 'PGRST303', message: 'JWT expired' }).mockResolvedValue('ok');
    await expect(withAuthRetry(client, run)).rejects.toMatchObject({ reason: 'workspace_changed' });
    expect(run).toHaveBeenCalledOnce();
  });
});
