import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import type { ViewRow } from '@crm/core';
import { useSession } from '../plugin';
import { usePagedView, useRow, useView } from '../useView';

type Id = MaybeRefOrGetter<string | null | undefined>;

const has = (id: Id) => () => !!toValue(id);

export type PipelineKind = 'outreach' | 'sales';
export type TemplateVersion = ViewRow<'templates'>;

export interface TemplateFamily {
  readonly key: string;
  readonly versions: readonly TemplateVersion[];
  readonly active: TemplateVersion | null;
}

export function usePipelines(kind: MaybeRefOrGetter<PipelineKind | null> = null) {
  return useView('pipelines', () => {
    const wanted = toValue(kind);
    return { filters: wanted ? [{ column: 'kind', op: 'eq', value: wanted }] : [], order: [{ column: 'name' }], count: null };
  });
}

export function useStages(pipelineId: Id) {
  return useView(
    'stages',
    () => ({ filters: [{ column: 'pipeline_id', op: 'eq', value: toValue(pipelineId) }], order: [{ column: 'position' }], count: null }),
    { enabled: has(pipelineId) },
  );
}

export function useCampaigns() {
  return useView('campaigns', {
    columns: ['id', 'name', 'status', 'pipeline_id', 'sender_identity_id', 'settings', 'archived_at'],
    order: [{ column: 'created_at', ascending: false }],
    count: null,
  });
}

export function useCampaignRow(campaignId: Id) {
  return useRow('campaigns', campaignId);
}

export function useCampaignHasLeads(campaignId: Id) {
  const leads = useView(
    'campaign_board',
    () => ({ columns: ['id'], filters: [{ column: 'campaign_id', op: 'eq', value: toValue(campaignId) }], page: { index: 0, size: 1 }, count: null }),
    { enabled: has(campaignId) },
  );
  return { hasLeads: computed(() => leads.rows.value.length > 0), isLoading: leads.isLoading };
}

export function useQualificationRules(campaignId: Id) {
  return useView(
    'qualification_rules',
    () => ({ filters: [{ column: 'campaign_id', op: 'eq', value: toValue(campaignId) }], order: [{ column: 'position' }], count: null }),
    { enabled: has(campaignId) },
  );
}

export function useSequenceSteps(campaignId: Id) {
  return useView(
    'sequence_steps',
    () => ({ filters: [{ column: 'campaign_id', op: 'eq', value: toValue(campaignId) }], order: [{ column: 'position' }], count: null }),
    { enabled: has(campaignId) },
  );
}

export function groupTemplates(rows: readonly TemplateVersion[]): TemplateFamily[] {
  const families = new Map<string, TemplateVersion[]>();
  for (const row of rows) families.set(row.key, [...(families.get(row.key) ?? []), row]);
  return [...families.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, versions]) => {
      const sorted = [...versions].sort((a, b) => b.version - a.version);
      return { key, versions: sorted, active: sorted.find((v) => v.active) ?? null };
    });
}

export function useTemplates() {
  const result = useView('templates', { order: [{ column: 'key' }, { column: 'version', ascending: false }], count: null });
  return { ...result, families: computed(() => groupTemplates(result.rows.value)) };
}

export function useSenderIdentities() {
  return useView('sender_identities', { order: [{ column: 'email' }], count: null });
}

export function useScrapeProfiles() {
  return useView('scrape_profiles', { order: [{ column: 'name' }], count: null });
}

export function useSignals() {
  return useView('signals', { order: [{ column: 'name' }], count: null });
}

export function useEnrichers() {
  return useView('enrichers', { order: [{ column: 'name' }], count: null });
}

export function useWebhooks() {
  return useView('webhooks', { order: [{ column: 'created_at' }], count: null });
}

export function useSuppressions(pageSize: MaybeRefOrGetter<number> = 25) {
  return usePagedView('suppressions', { order: [{ column: 'created_at', ascending: false }] }, { pageSize });
}

export function useBackfillJobs(signalId: Id) {
  return useView(
    'jobs',
    () => ({
      columns: ['id', 'status', 'last_error', 'company_id', 'updated_at'],
      filters: [
        { column: 'kind', op: 'eq', value: 'backfill' },
        { column: 'payload->>signal_id', op: 'eq', value: toValue(signalId) },
      ],
      order: [{ column: 'updated_at', ascending: false }],
      page: { index: 0, size: 100 },
    }),
    { enabled: has(signalId) },
  );
}

export function useCurrentWorkspace() {
  const session = useSession();
  return useRow('workspaces', () => session.workspace?.id ?? null);
}
