import { describe, expect, it } from 'vitest';
import { canCall, refreshesForEvent, refreshesForRpc, RPC_CATALOG, RPC_NAMES, VIEW_NAMES, type RpcName } from '../src';

const DOCUMENTED_EVENTS = [
  'company.created',
  'company.merged',
  'contact.picked',
  'fields.changed',
  'enrollment.created',
  'enrollment.stage_changed',
  'message.drafted',
  'message.sent',
  'message.received',
  'task.due',
  'deal.created',
  'deal.stage_changed',
  'deal.closed',
  'crawl.finished',
  'job.dead',
  'note',
];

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
  it('maps every documented event to existing views', () => {
    for (const type of DOCUMENTED_EVENTS) {
      const views = refreshesForEvent(type);
      expect(views).not.toBe('all');
      for (const view of views as readonly string[]) expect(VIEW_NAMES).toContain(view);
    }
  });

  it('refreshes everything on an unknown event', () => {
    expect(refreshesForEvent('something.new')).toBe('all');
  });
});
