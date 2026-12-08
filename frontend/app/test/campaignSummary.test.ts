import { describe, expect, it } from 'vitest';
import type { MessageCounts, PipelineStage } from '@crm/vue';
import { FUNNEL_COLUMNS, leadsReached, leadsUnsorted, stagesByPipeline, waitingItems, type CampaignSummary } from '../src/campaigns/campaignSummary';
import { waitingLabel } from '../src/campaigns/waitingText';

const stage = (key: string, position: number, kind: string, isAutomatic: boolean, isStart = false) => ({ key, label: key.replace('_', ' '), position, kind, is_automatic: isAutomatic, isStart }) as PipelineStage;

const STAGES: PipelineStage[] = [
  stage('new', 0, 'open', false, true),
  stage('strong', 1, 'open', true),
  stage('needs_check', 2, 'open', true),
  stage('qualified', 3, 'open', false),
  stage('contacted', 4, 'open', false),
  stage('won', 5, 'won', false),
  stage('dead', 6, 'lost', true),
  stage('disqualified', 7, 'lost', false),
];

const COUNTS = { new: 5, strong: 3, needs_check: 2, qualified: 4, contacted: 6, won: 1, dead: 7, disqualified: 9 };

const NO_MESSAGES: MessageCounts = { drafts: 0, follow_ups: 0, queued: 0, sent: 0, replies: 0, failed: 0 };

const CAMPAIGN = { enrolled_count: 37, crawled_count: 30, contacted_count: 7, replied_count: 2 } as CampaignSummary;

describe('campaign summary', () => {
  it('counts the start stage as not sorted yet', () => {
    expect(leadsUnsorted(STAGES, COUNTS)).toBe(5);
  });

  it('counts a stage as reached by every lead in it or in a later stage that is not lost', () => {
    expect(leadsReached('qualified', STAGES, COUNTS)).toBe(11);
    expect(leadsReached('missing', STAGES, COUNTS)).toBe(0);
  });

  it('builds the funnel from running totals only', () => {
    expect(FUNNEL_COLUMNS.map((column) => [column.heading, column.value(CAMPAIGN, STAGES, COUNTS)])).toEqual([
      ['Found', 37],
      ['Crawled', 30],
      ['Qualified', 11],
      ['Contacted', 7],
      ['Replied', 2],
    ]);
  });

  it('lists only what is waiting, in working order', () => {
    const items = waitingItems(STAGES, COUNTS, { ...NO_MESSAGES, drafts: 2, follow_ups: 1, replies: 4, failed: 3 });
    expect(items.map(waitingLabel)).toEqual(['3 strong', '2 needs check', '2 drafts to approve', '1 follow-up due', '5 not sorted yet']);
  });

  it('lists each review stage on its own, so the count matches where it leads, and leaves out dead leads', () => {
    expect(waitingItems(STAGES, { strong: 0, needs_check: 4, dead: 3 }, NO_MESSAGES).map(waitingLabel)).toEqual(['4 needs check']);
  });

  it('shows nothing for a campaign with nothing waiting', () => {
    expect(waitingItems(STAGES, { qualified: 1 }, NO_MESSAGES)).toEqual([]);
  });

  it('groups stages by pipeline and marks each start stage', () => {
    const row = (pipelineId: string, key: string, position: number) => ({
      id: `${pipelineId}-${key}`,
      pipeline_id: pipelineId,
      key,
      label: key,
      position,
      kind: 'open',
      is_automatic: false,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    });
    const rows = [row('p1', 'b', 1), row('p2', 'x', 0), row('p1', 'a', 0)];
    const grouped = stagesByPipeline(rows);
    expect(grouped.get('p1')?.map((s) => [s.key, s.isStart])).toEqual([
      ['a', true],
      ['b', false],
    ]);
    expect(grouped.get('p2')?.map((s) => s.isStart)).toEqual([true]);
  });
});
