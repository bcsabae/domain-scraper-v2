import type { ViewRow } from '@crm/core';
import { isTriageStage, selectStages, stageKeys, sumCounts, withStartStage, type MessageCounts, type PipelineStage } from '@crm/vue';
import { QUALIFIED_STAGE } from '../packStages';

export type CampaignSummary = Pick<
  ViewRow<'campaigns'>,
  'id' | 'name' | 'status' | 'created_at' | 'pipeline_id' | 'stage_counts' | 'enrolled_count' | 'crawled_count' | 'contacted_count' | 'replied_count'
>;

export type StageCounts = Readonly<Record<string, number>>;

export interface WaitingItem {
  readonly key: 'review' | 'drafts' | 'follow_ups' | 'unsorted';
  readonly count: number;
  readonly stage?: PipelineStage;
}

export interface FunnelColumn {
  readonly heading: string;
  readonly value: (campaign: CampaignSummary, stages: readonly PipelineStage[], counts: StageCounts) => number | null;
}

export const isReviewStage = (stage: PipelineStage): boolean => isTriageStage(stage) && stage.kind === 'open' && !stage.isStart;

export function leadsUnsorted(stages: readonly PipelineStage[], counts: StageCounts): number {
  return sumCounts(counts, stageKeys(stages.filter((stage) => stage.isStart)));
}

export function leadsReached(stageKey: string, stages: readonly PipelineStage[], counts: StageCounts): number {
  const from = stages.find((stage) => stage.key === stageKey);
  if (!from) return 0;
  return sumCounts(counts, stageKeys(stages.filter((stage) => stage.position >= from.position && stage.kind !== 'lost')));
}

export const FUNNEL_COLUMNS: readonly FunnelColumn[] = [
  { heading: 'Found', value: (campaign) => campaign.enrolled_count },
  { heading: 'Crawled', value: (campaign) => campaign.crawled_count },
  { heading: 'Qualified', value: (_campaign, stages, counts) => leadsReached(QUALIFIED_STAGE, stages, counts) },
  { heading: 'Contacted', value: (campaign) => campaign.contacted_count },
  { heading: 'Replied', value: (campaign) => campaign.replied_count },
];

export function stagesByPipeline(rows: readonly ViewRow<'stages'>[]): ReadonlyMap<string, PipelineStage[]> {
  const groups = new Map<string, ViewRow<'stages'>[]>();
  for (const row of rows) groups.set(row.pipeline_id, [...(groups.get(row.pipeline_id) ?? []), row]);
  return new Map([...groups].map(([pipelineId, stages]) => [pipelineId, withStartStage(stages)]));
}

export function waitingItems(stages: readonly PipelineStage[], counts: StageCounts, messages: MessageCounts): WaitingItem[] {
  const items: WaitingItem[] = [
    ...selectStages(stages, isReviewStage).map((stage) => ({ key: 'review' as const, count: counts[stage.key ?? ''] ?? 0, stage })),
    { key: 'drafts', count: messages.drafts ?? 0 },
    { key: 'follow_ups', count: messages.follow_ups ?? 0 },
    { key: 'unsorted', count: leadsUnsorted(stages, counts) },
  ];
  return items.filter((item) => item.count > 0);
}
