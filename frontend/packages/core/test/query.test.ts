import { describe, expect, it, vi } from 'vitest';
import { applyFilter, createCrmClient, CrmError, MAX_PAGE_SIZE, pageRange } from '../src';

describe('pageRange', () => {
  it('turns a page into an inclusive row range', () => {
    expect(pageRange({ index: 0, size: 50 })).toEqual([0, 49]);
    expect(pageRange({ index: 2, size: 25 })).toEqual([50, 74]);
  });

  it.each([
    [{ index: -1, size: 10 }],
    [{ index: 0, size: 0 }],
    [{ index: 0, size: MAX_PAGE_SIZE + 1 }],
    [{ index: 1.5, size: 10 }],
  ])('refuses %o', (page) => {
    expect(() => pageRange(page)).toThrow(CrmError);
  });
});

describe('applyFilter', () => {
  const target = () => {
    const calls: unknown[][] = [];
    const record = (op: string) => (...args: unknown[]) => {
      calls.push([op, ...args]);
      return builder;
    };
    const builder = {
      calls,
      eq: record('eq'), neq: record('neq'), lt: record('lt'), lte: record('lte'), gt: record('gt'), gte: record('gte'),
      in: record('in'), is: record('is'), ilike: record('ilike'),
    };
    return builder;
  };

  it('calls the matching builder method', () => {
    const t = target();
    applyFilter(t, { column: 'stage_key', op: 'in', value: ['strong', 'needs_check'] });
    applyFilter(t, { column: 'archived_at', op: 'is', value: null });
    applyFilter(t, { column: 'company_attributes->>engine', op: 'eq', value: 'shoprenter' });
    expect(t.calls).toEqual([
      ['in', 'stage_key', ['strong', 'needs_check']],
      ['is', 'archived_at', null],
      ['eq', 'company_attributes->>engine', 'shoprenter'],
    ]);
  });

  it('refuses values of the wrong shape', () => {
    expect(() => applyFilter(target(), { column: 'x', op: 'in', value: 'a' })).toThrow(CrmError);
    expect(() => applyFilter(target(), { column: 'x', op: 'is', value: 'a' })).toThrow(CrmError);
    expect(() => applyFilter(target(), { column: 'x', op: 'ilike', value: 3 })).toThrow(CrmError);
  });
});

describe('the workspace header', () => {
  const setup = () => {
    const fetchMock = vi.fn(async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const client = createCrmClient({ url: 'http://api.test', anonKey: 'anon', fetch: fetchMock as unknown as typeof fetch });
    const sentHeader = (call: number) => new Headers((fetchMock.mock.calls[call] as unknown as [string, RequestInit])[1].headers).get('x-workspace-id');
    return { client, fetchMock, sentHeader };
  };

  it('is sent on reads and RPCs once a workspace is chosen', async () => {
    const { client, sentHeader } = setup();
    client.setWorkspace('3f2a8c10-6b1d-4e0f-8a55-0c9e7d1b2a44');
    await client.supabase.from('campaigns').select('id');
    await client.supabase.rpc('activate_template', { p_id: 'x' });
    expect(sentHeader(0)).toBe('3f2a8c10-6b1d-4e0f-8a55-0c9e7d1b2a44');
    expect(sentHeader(1)).toBe('3f2a8c10-6b1d-4e0f-8a55-0c9e7d1b2a44');
  });

  it('keeps a header the call already set for its own workspace', async () => {
    const { client, sentHeader } = setup();
    client.setWorkspace('3f2a8c10-6b1d-4e0f-8a55-0c9e7d1b2a44');
    await client.supabase.from('campaigns').select('id').setHeader('x-workspace-id', '9e8d7c6b-5a49-4382-9170-6f5e4d3c2b1a');
    expect(sentHeader(0)).toBe('9e8d7c6b-5a49-4382-9170-6f5e4d3c2b1a');
  });

  it('is not sent when listing the workspaces', async () => {
    const { client, sentHeader } = setup();
    client.setWorkspace('3f2a8c10-6b1d-4e0f-8a55-0c9e7d1b2a44');
    await client.supabase.from('workspaces').select('id');
    expect(sentHeader(0)).toBeNull();
  });

  it('is not sent before a workspace is chosen', async () => {
    const { client, sentHeader } = setup();
    await client.supabase.from('workspaces').select('id');
    expect(sentHeader(0)).toBeNull();
  });

  it('is never sent to other endpoints', async () => {
    const { client, fetchMock } = setup();
    client.setWorkspace('3f2a8c10-6b1d-4e0f-8a55-0c9e7d1b2a44');
    await client.supabase.auth.signInWithPassword({ email: 'a@example.test', password: 'x' }).catch(() => undefined);
    const authCall = fetchMock.mock.calls.find((c) => String((c as unknown[])[0]).includes('/auth/v1/')) as unknown as [string, RequestInit] | undefined;
    expect(authCall).toBeDefined();
    expect(new Headers(authCall?.[1].headers).get('x-workspace-id')).toBeNull();
  });
});
