import { computed, toValue, type MaybeRefOrGetter, type Ref } from 'vue';
import type { Filter } from '@crm/core';
import { usePagedView } from '../useView';
import { boardFilters, boardOrder } from './board';
import { selectStages, stageKeys, type StageFilter } from './stages';
import { useCampaignStages } from './useCampaignStages';

export interface CampaignBoardOptions {
  readonly campaignId: MaybeRefOrGetter<string | null | undefined>;
  readonly stageFilter?: Ref<StageFilter | null | undefined> | (() => StageFilter | null | undefined);
  readonly filters?: MaybeRefOrGetter<readonly Filter[] | undefined>;
  readonly sort?: MaybeRefOrGetter<string | null | undefined>;
  readonly pageSize?: MaybeRefOrGetter<number | undefined>;
}

export function useCampaignBoard(options: CampaignBoardOptions) {
  const stages = useCampaignStages(options.campaignId);
  const selectedKeys = computed(() => {
    const filter = toValue(options.stageFilter);
    return filter ? stageKeys(selectStages(stages.stages.value, filter)) : null;
  });
  const ready = computed(() => !!toValue(options.campaignId) && (!toValue(options.stageFilter) || stages.loaded.value));
  const board = usePagedView(
    'campaign_board',
    () => ({
      filters: boardFilters(toValue(options.campaignId) ?? '', selectedKeys.value, toValue(options.filters)),
      order: boardOrder(toValue(options.sort)),
    }),
    { enabled: ready, pageSize: () => toValue(options.pageSize) ?? 50 },
  );
  const waiting = computed(() => !ready.value && !!toValue(options.campaignId) && !stages.error.value);
  return {
    ...board,
    isLoading: computed(() => waiting.value || board.isLoading.value),
    error: computed(() => board.error.value ?? (toValue(options.stageFilter) ? stages.error.value : null)),
    selectedKeys,
    stages,
  };
}
