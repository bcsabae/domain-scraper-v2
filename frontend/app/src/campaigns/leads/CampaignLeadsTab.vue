<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useCampaignStages, useEnrichers } from '@crm/vue';
import { buttonClasses, LeadTable, Select, StageTabs, StateView, Tabs } from '@crm/ui';
import { campaignRoute, ROUTES } from '../../layout/navigation';
import { ALL_LEADS, ALL_STAGES, groupCount, groupStages, LEAD_GROUPS, leadGroup, leadsQuery, parseLeadsQuery, rememberedLeadsQuery, perGroup, statusFilter, statusFilters, type LeadGroupKey, type LeadsView } from './leadGroups';

const props = defineProps<{ campaignId: string }>();

const route = useRoute();
const router = useRouter();
const stages = useCampaignStages(() => props.campaignId);
const enrichers = useEnrichers();
const showOptions = computed(() => statusFilters(enrichers.rows.value.filter((enricher) => enricher.kind !== 'maps')));

const view = computed(() => parseLeadsQuery(route.query));
const group = computed(() => leadGroup(view.value.group));
const tabStages = computed(() => groupStages(group.value, stages.stages.value));
const stageKey = computed(() => {
  const asked = view.value.stage;
  if (asked === ALL_STAGES) return null;
  if (asked && tabStages.value.some((stage) => stage.key === asked)) return asked;
  return group.value.defaultStage?.(tabStages.value, stages.counts.value) ?? null;
});

const show = (change: Partial<LeadsView>) => void router.replace({ query: leadsQuery({ ...view.value, ...change }) });

const groupTab = computed({ get: () => group.value.key, set: (key: LeadGroupKey) => show({ group: key, stage: null }) });
const stageTab = computed({ get: () => stageKey.value, set: (key: string | null) => show({ stage: key ?? (group.value.defaultStage ? ALL_STAGES : null) }) });
const shown = computed(() => statusFilter(showOptions.value, view.value.show));
const showChoice = computed({ get: (): string => shown.value.value, set: (key: string) => show({ show: key }) });

const memoryKey = () => `crm.leads-view:${props.campaignId}`;
onMounted(() => {
  const remembered = rememberedLeadsQuery(sessionStorage.getItem(memoryKey()));
  if (Object.keys(route.query).length === 0 && remembered) void router.replace({ query: remembered });
});
watch(
  () => route.query,
  (query) => sessionStorage.setItem(memoryKey(), JSON.stringify(leadsQuery(parseLeadsQuery(query)))),
  { deep: true },
);

const groupTabs = computed(() => LEAD_GROUPS.map((item) => ({ key: item.key, label: item.label, count: groupCount(item, stages.stages.value, stages.counts.value) })));
const stageFilter = computed(() => (stageKey.value ? { keys: [stageKey.value] } : group.value.filter));
const total = computed(() => Object.values(stages.counts.value).reduce((sum, count) => sum + count, 0));

const initialColumns = () => perGroup((item) => item.columns);
const initialSorts = () => perGroup((item) => item.sort);
const columns = ref(initialColumns());
const sorts = ref(initialSorts());
const groupColumns = computed({ get: () => columns.value[group.value.key], set: (value) => (columns.value[group.value.key] = value) });
const groupSort = computed({ get: () => sorts.value[group.value.key], set: (value) => (sorts.value[group.value.key] = value) });

watch(
  () => props.campaignId,
  () => {
    columns.value = initialColumns();
    sorts.value = initialSorts();
  },
);
</script>

<template>
  <StateView :loading="!stages.loaded.value && stages.isLoading.value" :error="stages.error.value" :empty="stages.loaded.value && total === 0" @retry="stages.refetch()">
    <template #empty>
      <p>No leads in this campaign yet.</p>
      <RouterLink :to="campaignRoute(campaignId, ROUTES.campaignFind)" :class="buttonClasses({ size: 'sm', variant: 'primary' })">Find companies</RouterLink>
    </template>
    <div class="flex flex-col gap-4">
      <Tabs v-model="groupTab" :tabs="groupTabs" label="Lead groups" />
      <LeadTable
        v-model:columns="groupColumns"
        v-model:sort="groupSort"
        :campaign-id="campaignId"
        :stage-filter="stageFilter"
        :filters="shown.filters"
        :any-of="shown.anyOf"
        :table-id="group.key"
        :page-size="100"
        fill
        :clickable="false"
        :empty-text="shown.value === ALL_LEADS ? group.emptyText : 'No leads match this filter.'"
      >
        <template #toolbar>
          <StageTabs v-if="group.stageTabs && tabStages.length > 1" v-model="stageTab" :stages="tabStages" :counts="stages.counts.value" all-label="All" />
          <Select v-model="showChoice" :options="showOptions" size="sm" class="w-60" aria-label="Show" />
        </template>
      </LeadTable>
    </div>
  </StateView>
</template>
