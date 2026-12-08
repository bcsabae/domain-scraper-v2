import type { RouteLocationRaw } from 'vue-router';
import type { BadgeTone } from '@crm/ui';
import type { PipelineStage } from '@crm/vue';
import { campaignRoute, ROUTES } from '../layout/navigation';
import { isReviewStage, type StageCounts, type WaitingItem } from './campaignSummary';
import { leadsQuery } from './leads/leadGroups';

const LABELS: Readonly<Record<WaitingItem['key'], (count: number) => string>> = {
  review: (n) => `${n} to review`,
  drafts: (n) => `${n} ${n === 1 ? 'draft' : 'drafts'} to approve`,
  follow_ups: (n) => `${n} ${n === 1 ? 'follow-up' : 'follow-ups'} due`,
  unsorted: (n) => `${n} not sorted yet`,
};

const TONES: Readonly<Record<WaitingItem['key'], BadgeTone>> = {
  review: 'info',
  drafts: 'info',
  follow_ups: 'info',
  unsorted: 'neutral',
};

export const waitingLabel = (item: WaitingItem): string => (item.stage ? `${item.count} ${item.stage.label.toLowerCase()}` : LABELS[item.key](item.count));
export const waitingTone = (item: WaitingItem): BadgeTone => TONES[item.key];

export function waitingTarget(item: WaitingItem, campaignId: string, stages: readonly PipelineStage[], counts: StageCounts): RouteLocationRaw | null {
  const pick = item.key === 'review' ? (item.stage ?? stages.find((stage) => isReviewStage(stage) && (counts[stage.key ?? ''] ?? 0) > 0)) : item.key === 'unsorted' ? stages.find((stage) => stage.isStart) : null;
  if (pick === null) return null;
  return campaignRoute(campaignId, ROUTES.campaignLeads, leadsQuery({ stage: pick?.key ?? null }));
}
