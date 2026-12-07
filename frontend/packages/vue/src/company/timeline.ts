import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import type { ViewRow } from '@crm/core';
import { combineReads } from '../combineReads';
import { usePagedView, useView } from '../useView';

export const TIMELINE_COLUMNS = ['id', 'type', 'payload', 'actor_kind', 'actor_user_id', 'created_at', 'company_id', 'enrollment_id', 'deal_id'] as const;

export type TimelineRow = Pick<ViewRow<'timeline'>, (typeof TIMELINE_COLUMNS)[number]>;

export type TimelineSubject = 'company_id' | 'enrollment_id' | 'deal_id' | 'contact_id';

export function useTimeline(
  subject: MaybeRefOrGetter<TimelineSubject>,
  id: MaybeRefOrGetter<string | null | undefined>,
  options: { readonly pageSize?: MaybeRefOrGetter<number> } = {},
) {
  return usePagedView(
    'timeline',
    () => ({
      columns: TIMELINE_COLUMNS,
      filters: [{ column: toValue(subject), op: 'eq', value: toValue(id) }],
      order: [{ column: 'created_at', ascending: false }, { column: 'id', ascending: false }],
    }),
    { enabled: () => !!toValue(id), pageSize: options.pageSize ?? 50 },
  );
}

function firstLabel<T extends { readonly label: string | null }>(rows: readonly T[], preferred: (row: T) => boolean): string | null {
  return (rows.find(preferred) ?? rows[0])?.label ?? null;
}

export function useTimelineLabels() {
  const stages = useView('stages', { columns: ['pipeline_id', 'key', 'label'], count: null });
  const campaigns = useView('campaigns', { columns: ['id', 'pipeline_id'], count: null });
  const fields = useView('field_definitions', { columns: ['entity', 'key', 'label', 'campaign_id'], count: null });
  const members = useView('members', { columns: ['user_id', 'email'], count: null });

  const pipelineOfCampaign = computed(() => new Map(campaigns.rows.value.map((row) => [row.id, row.pipeline_id])));
  const emails = computed(() => new Map(members.rows.value.map((row) => [row.user_id, row.email])));

  const stageLabel = (key: string, campaignId: string | null = null): string | null => {
    const pipelineId = campaignId ? pipelineOfCampaign.value.get(campaignId) : undefined;
    return firstLabel(
      stages.rows.value.filter((stage) => stage.key === key),
      (stage) => stage.pipeline_id === pipelineId,
    );
  };

  const fieldLabel = (key: string, entity: string | null = null): string | null =>
    firstLabel(
      fields.rows.value.filter((field) => field.key === key && (entity === null || field.entity === entity)),
      (field) => field.campaign_id === null,
    );

  const memberEmail = (userId: string | null | undefined): string | null => (userId ? (emails.value.get(userId) ?? null) : null);

  return { stageLabel, fieldLabel, memberEmail, ...combineReads(stages, campaigns, fields, members) };
}

export type TimelineLabels = ReturnType<typeof useTimelineLabels>;
