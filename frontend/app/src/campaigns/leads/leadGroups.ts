import { isReviewStage } from '../campaignSummary';
import { DEFAULT_BOARD_SORT, isInProgressStage, isTriageStage, selectStages, stageKeys, sumCounts, type BoardFilter, type PipelineStage, type StageFilter, type StageMatch } from '@crm/vue';

export type LeadGroupKey = 'to_sort' | 'in_progress' | 'closed';

export interface LeadGroup {
  readonly key: LeadGroupKey;
  readonly label: string;
  readonly filter: StageFilter;
  readonly stageTabs: boolean;
  readonly columns: readonly string[];
  readonly sort: string;
  readonly emptyText: string;
  readonly defaultStage?: (stages: readonly PipelineStage[], counts: Readonly<Record<string, number>>) => string | null;
}

export const ALL_STAGES = 'all';

const CLOSED: StageMatch = { kinds: ['won', 'lost'], automatic: false };

export const LEAD_GROUPS: readonly LeadGroup[] = [
  {
    key: 'to_sort',
    label: 'To sort',
    filter: isTriageStage,
    stageTabs: true,
    columns: ['company_name', 'domain', 'stage', 'crawl', 'enrichments'],
    sort: DEFAULT_BOARD_SORT,
    emptyText: 'Nothing to sort here.',
    defaultStage: (stages, counts) => stages.find((stage) => isReviewStage(stage) && (counts[stage.key ?? ''] ?? 0) > 0)?.key ?? null,
  },
  {
    key: 'in_progress',
    label: 'In progress',
    filter: isInProgressStage,
    stageTabs: true,
    columns: ['company_name', 'contact', 'stage_move', 'next_action_at', 'updated_at'],
    sort: 'next_action_at',
    emptyText: 'No leads in progress yet. Qualified leads show up here.',
  },
  {
    key: 'closed',
    label: 'Closed',
    filter: CLOSED,
    stageTabs: true,
    columns: ['company_name', 'domain', 'stage', 'outcome_reason', 'updated_at'],
    sort: 'updated_at.desc',
    emptyText: 'No closed leads yet.',
  },
];

export const DEFAULT_GROUP: LeadGroup = LEAD_GROUPS[0] as LeadGroup;

export function leadGroup(key: unknown): LeadGroup {
  return LEAD_GROUPS.find((group) => group.key === key) ?? DEFAULT_GROUP;
}

export function perGroup<T>(pick: (group: LeadGroup) => T): Record<LeadGroupKey, T> {
  return Object.fromEntries(LEAD_GROUPS.map((group) => [group.key, pick(group)])) as Record<LeadGroupKey, T>;
}

export function groupStages(group: LeadGroup, stages: readonly PipelineStage[]): PipelineStage[] {
  return selectStages(stages, group.filter);
}

export function groupCount(group: LeadGroup, stages: readonly PipelineStage[], counts: Readonly<Record<string, number>>): number {
  return sumCounts(counts, stageKeys(groupStages(group, stages)));
}

export const ALL_LEADS = 'all';

export interface StatusFilter {
  readonly value: string;
  readonly label: string;
  readonly filters: readonly BoardFilter[];
  readonly anyOf: readonly BoardFilter[];
}

const BUSY = ['queued', 'running'];
const FAILED = ['failed', 'dead'];

export const CRAWL_STATUS_FILTERS: readonly StatusFilter[] = [
  { value: ALL_LEADS, label: 'All leads', filters: [], anyOf: [] },
  { value: 'crawling', label: 'Crawling now', filters: [{ column: 'latest_jobs->crawl->>status', op: 'in', value: BUSY }], anyOf: [] },
  {
    value: 'not_crawled',
    label: 'Never crawled',
    filters: [
      { column: 'crawl_status', op: 'is', value: null },
      { column: 'latest_jobs->crawl', op: 'is', value: null },
    ],
    anyOf: [],
  },
  {
    value: 'crawl_failed',
    label: 'Crawl failed',
    filters: [],
    anyOf: [
      { column: 'crawl_status', op: 'eq', value: 'failed' },
      { column: 'latest_jobs->crawl->>status', op: 'in', value: FAILED },
    ],
  },
  { value: 'no_pages', label: 'No pages found', filters: [{ column: 'crawl_status', op: 'eq', value: 'empty' }], anyOf: [] },
];

export function statusFilters(enrichers: readonly { readonly id: string; readonly name: string }[]): StatusFilter[] {
  return [
    ...CRAWL_STATUS_FILTERS,
    ...enrichers.map((enricher) => ({
      value: `failed:${enricher.id}`,
      label: `${enricher.name} failed`,
      filters: [{ column: `latest_enrichments->"${enricher.id}"->>status` as const, op: 'in' as const, value: FAILED }],
      anyOf: [],
    })),
  ];
}

export function statusFilter(filters: readonly StatusFilter[], value: string): StatusFilter {
  return filters.find((filter) => filter.value === value) ?? (CRAWL_STATUS_FILTERS[0] as StatusFilter);
}

export interface LeadsView {
  readonly group: LeadGroupKey;
  readonly stage: string | null;
  readonly show: string;
}

export function parseLeadsQuery(query: Readonly<Record<string, unknown>>): LeadsView {
  const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null);
  return { group: leadGroup(query.group).key, stage: text(query.stage), show: text(query.show) ?? ALL_LEADS };
}

export function leadsQuery(view: Partial<LeadsView>): Record<string, string> {
  return {
    ...(view.group && view.group !== DEFAULT_GROUP.key ? { group: view.group } : {}),
    ...(view.stage ? { stage: view.stage } : {}),
    ...(view.show && view.show !== ALL_LEADS ? { show: view.show } : {}),
  };
}

export function rememberedLeadsQuery(raw: string | null): Record<string, string> | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const query = leadsQuery(parseLeadsQuery(value as Record<string, unknown>));
    return Object.keys(query).length > 0 ? query : null;
  } catch {
    return null;
  }
}
