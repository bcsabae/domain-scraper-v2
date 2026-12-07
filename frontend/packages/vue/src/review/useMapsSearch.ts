import { computed, ref, toValue, type MaybeRefOrGetter } from 'vue';
import { MAX_PAGE_SIZE, type Json, type ViewRow } from '@crm/core';
import { useAction } from '../useAction';
import { useJob } from '../useJob';
import { useView } from '../useView';
import { asArray, asObject, asText } from './json';

export const MAPS_SOURCE = 'maps search';

export const MAPS_RESULT_COLUMNS = ['id', 'company_id', 'company_name', 'domain', 'stage_label', 'crawl_status', 'created_at'] as const;

export type MapsResult = Pick<ViewRow<'campaign_board'>, (typeof MAPS_RESULT_COLUMNS)[number]>;

export interface OtherCampaign {
  readonly campaignId: string;
  readonly campaignName: string;
  readonly stageLabel: string | null;
}

export function otherCampaigns(enrollments: Json | null | undefined, campaignId: string): OtherCampaign[] {
  return asArray(enrollments).flatMap((entry) => {
    const enrollment = asObject(entry);
    const id = asText(enrollment.campaign_id);
    if (!id || id === campaignId) return [];
    return [{ campaignId: id, campaignName: asText(enrollment.campaign_name) ?? 'Another campaign', stageLabel: asText(enrollment.stage_label) }];
  });
}

export interface KnownCompany {
  readonly otherCampaigns: readonly OtherCampaign[];
  readonly existedBefore: boolean;
}

export function knownCompany(
  detail: { readonly enrollments: Json | null; readonly created_at: string },
  campaignId: string,
  searchStartedAt: string | null,
): KnownCompany {
  return {
    otherCampaigns: otherCampaigns(detail.enrollments, campaignId),
    existedBefore: searchStartedAt !== null && Date.parse(detail.created_at) < Date.parse(searchStartedAt),
  };
}

export function isKnown(known: KnownCompany | undefined): boolean {
  return !!known && (known.existedBefore || known.otherCampaigns.length > 0);
}

export function useMapsSearch(campaignId: MaybeRefOrGetter<string | null | undefined>) {
  const jobId = ref<string | null>(null);
  const action = useAction('maps_search', {
    onSuccess: (id) => {
      jobId.value = id;
    },
  });
  const job = useJob(jobId);
  const startedAt = computed(() => job.job.value?.created_at ?? null);

  const results = useView(
    'campaign_board',
    () => ({
      columns: MAPS_RESULT_COLUMNS,
      filters: [
        { column: 'campaign_id', op: 'eq', value: toValue(campaignId) },
        { column: 'source', op: 'eq', value: MAPS_SOURCE },
        { column: 'created_at', op: 'gte', value: startedAt.value },
      ],
      order: [{ column: 'company_name' }],
      page: { index: 0, size: MAX_PAGE_SIZE },
      count: null,
    }),
    { enabled: () => !!toValue(campaignId) && !!startedAt.value && job.finished.value },
  );

  const companyIds = computed(() => results.rows.value.flatMap((r) => (r.company_id ? [r.company_id] : [])));
  const details = useView(
    'company_detail',
    () => ({ columns: ['id', 'enrollments', 'created_at'] as const, filters: [{ column: 'id', op: 'in', value: companyIds.value }], count: null }),
    { enabled: () => companyIds.value.length > 0 },
  );
  const known = computed(() => {
    const campaign = toValue(campaignId) ?? '';
    return new Map(details.rows.value.map((d) => [d.id, knownCompany(d, campaign, startedAt.value)]));
  });

  const search = (query: string, location: string) => {
    const campaign = toValue(campaignId);
    return action.run({
      p_query: query.trim(),
      ...(location.trim() ? { p_location: location.trim() } : {}),
      ...(campaign ? { p_campaign_id: campaign } : {}),
    });
  };

  return {
    search,
    pending: action.pending,
    error: action.error,
    allowed: action.allowed,
    jobId: computed(() => jobId.value),
    job,
    results: results.rows,
    resultsLoading: results.isLoading,
    resultsError: computed(() => results.error.value ?? details.error.value),
    known,
  };
}
