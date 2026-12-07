import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canCall, refreshesForEvent, refreshesForRpc, RPC_CATALOG, WEBHOOK_EVENTS, type RpcName } from '../src';
import { RPC_NAMES, VIEW_NAMES } from '../src/api';

const MIGRATIONS = resolve(process.cwd(), '../supabase/migrations');
const EVENT_NAMES_FUNCTION = /create (?:or replace )?function private\.event_names\(\)[\s\S]*?\$\$([\s\S]*?)\$\$/g;

function serverEventNames(): string[] {
  const definitions = readdirSync(MIGRATIONS)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .flatMap((file) => [...readFileSync(resolve(MIGRATIONS, file), 'utf8').matchAll(EVENT_NAMES_FUNCTION)].map((match) => match[1] ?? ''));
  const latest = definitions.at(-1);
  if (!latest) throw new Error('private.event_names() not found in the migrations');
  return [...latest.matchAll(/'([a-z_.]+)'/g)].map((match) => match[1] as string);
}

const SERVER_EVENTS = serverEventNames();
const TIMELINE_TYPES = [...SERVER_EVENTS, 'note'];

describe('the RPC catalog contract', () => {
  it('has exactly one entry per api_v1 RPC', () => {
    expect(Object.keys(RPC_CATALOG).sort()).toEqual([...RPC_NAMES].sort());
  });

  it('refreshes only views that exist', () => {
    for (const name of RPC_NAMES) {
      for (const view of refreshesForRpc(name)) expect(VIEW_NAMES).toContain(view);
    }
  });

  it('marks the documented owner-only RPCs', () => {
    const ownerOnly = RPC_NAMES.filter((name) => RPC_CATALOG[name].access === 'owner').sort();
    expect(ownerOnly).toEqual(
      ['erase_company', 'erase_contact', 'remove_suppression', 'rotate_ingest_key', 'start_mailbox_connect', 'store_secret', 'update_workspace_settings'].sort(),
    );
  });

  it('every client write refreshes something', () => {
    const reads: RpcName[] = ['segment_companies'];
    const silent = RPC_NAMES.filter((n) => RPC_CATALOG[n].access !== 'worker' && RPC_CATALOG[n].access !== 'service')
      .filter((n) => refreshesForRpc(n).length === 0);
    expect(silent).toEqual(reads);
  });
});

describe('who may call what', () => {
  it('lets app roles call client RPCs', () => {
    for (const role of ['owner', 'member', 'integration'] as const) expect(canCall('move_stage', role)).toBe(true);
    expect(canCall('move_stage', 'worker')).toBe(false);
    expect(canCall('move_stage', null)).toBe(false);
  });

  it('keeps owner-only RPCs for owners', () => {
    expect(canCall('rotate_ingest_key', 'owner')).toBe(true);
    expect(canCall('rotate_ingest_key', 'member')).toBe(false);
    expect(canCall('rotate_ingest_key', 'integration')).toBe(false);
  });

  it('never offers worker or service RPCs', () => {
    expect(canCall('claim_jobs', 'owner')).toBe(false);
    expect(canCall('ingest_lead', 'owner')).toBe(false);
  });
});

describe('realtime refresh', () => {
  it('reads the event list from the migrations', () => {
    expect(SERVER_EVENTS).toContain('enrollment.stage_changed');
    expect(SERVER_EVENTS.length).toBeGreaterThan(10);
  });

  it('maps every server event and notes to existing views', () => {
    for (const type of TIMELINE_TYPES) {
      const views = refreshesForEvent(type);
      expect(views).not.toBe('all');
      for (const view of views as readonly string[]) expect(VIEW_NAMES).toContain(view);
    }
  });

  it('refreshes everything on an unknown event', () => {
    expect(refreshesForEvent('something.new')).toBe('all');
  });
});

describe('webhook events', () => {
  it('offers exactly the server events and manual', () => {
    expect([...WEBHOOK_EVENTS].sort()).toEqual([...SERVER_EVENTS, 'manual'].sort());
  });
});
