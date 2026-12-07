import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { canCall, type Json } from '@crm/core';
import { OUTCOME_REASONS_KEY } from '../campaign/campaignView';
import { useCampaignView } from '../campaign/useCampaign';
import { useSession } from '../plugin';
import { useAction, type ActionOptions } from '../useAction';
import { useDraft } from '../useDraft';
import { campaignValues, type Campaign, type CampaignDraft } from './campaignDraft';
import { enricherToDraft, enricherValues } from './enricherDraft';
import { outcomeReasonsValue, readOutcomeReasons, type OutcomeReasonRow } from './outcomeReasons';
import { rulesPayload, type RuleRow } from './rulesDraft';
import { scrapeProfileToDraft, scrapeProfileValues } from './scrapeProfileDraft';
import { stepsPayload, type StepRow } from './sequenceDraft';
import { useCurrentWorkspace, useEnrichers, useScrapeProfiles, useSignals, useWebhooks, type TemplateFamily } from './settingsViews';
import { signalToDraft, signalValues } from './signalDraft';
import { pipelineValues, type PipelineDraft } from './stagesDraft';
import { templateValues, type TemplateDraft } from './templateDraft';
import { useProblemFlags, useSavedNotice } from './useFormChecks';
import { useRecordEditor } from './useRecordEditor';
import { useSettingsReport } from './settingsScope';
import { webhookToDraft, webhookValues } from './webhookDraft';
import { workspaceSettingsChange } from './workspaceSettingsDraft';

type Id = MaybeRefOrGetter<string | null | undefined>;

export function useEnricherEditor() {
  const enrichers = useEnrichers();
  const editor = useRecordEditor({
    rows: enrichers.rows,
    toDraft: enricherToDraft,
    action: 'save_enricher',
    toArgs: (draft, id) => ({ p_values: enricherValues(draft, id) }),
  });
  return { records: enrichers, ...editor };
}

export function useScrapeProfileEditor() {
  const profiles = useScrapeProfiles();
  const session = useSession();
  const editor = useRecordEditor({
    rows: profiles.rows,
    toDraft: (row) => scrapeProfileToDraft(row, profiles.rows.value.length === 0),
    action: 'save_scrape_profile',
    toArgs: (draft, id) => ({ p_values: scrapeProfileValues(draft, id, session.isOwner) }),
  });
  return { records: profiles, ...editor };
}

export function useSignalEditor() {
  const signals = useSignals();
  const editor = useRecordEditor({
    rows: signals.rows,
    toDraft: signalToDraft,
    action: 'save_signal',
    toArgs: (draft, id) => ({ p_values: signalValues(draft, id) }),
  });
  return { records: signals, ...editor };
}

export function useWebhookEditor() {
  const webhooks = useWebhooks();
  const session = useSession();
  const editor = useRecordEditor({
    rows: webhooks.rows,
    toDraft: webhookToDraft,
    action: 'save_webhook',
    toArgs: (draft, id) => ({ p_values: webhookValues(draft, id, session.isOwner) }),
  });
  return { records: webhooks, ...editor };
}

export function useWorkspaceSettingsEditor() {
  const session = useSession();
  const workspace = useCurrentWorkspace();
  const settings = computed<Json>(() => workspace.row.value?.settings ?? {});
  const { draft, dirty } = useDraft(settings, (value) => value, { identity: () => workspace.row.value?.id ?? null });
  const { saved, markSaved } = useSavedNotice(dirty);
  const save = useAction('update_workspace_settings', { onSuccess: markSaved });
  const checks = useProblemFlags();
  const submit = () => save.trigger({ p_values: workspaceSettingsChange(settings.value, draft.value) });
  useSettingsReport({ dirty, saved, save: async () => !checks.any.value && (await submit()) !== null });
  return {
    workspace,
    draft,
    dirty,
    saved,
    checks,
    save,
    mayEdit: computed(() => canCall('update_workspace_settings', session.role)),
    submit,
  };
}

export function useOutcomeReasonsEditor(campaignId: Id) {
  const view = useCampaignView(campaignId);
  const { draft } = useDraft(() => view.campaign.value?.view ?? null, readOutcomeReasons, { identity: () => toValue(campaignId) });
  const comparable = (rows: readonly OutcomeReasonRow[]) => JSON.stringify(outcomeReasonsValue(rows));
  const dirty = computed(() => comparable(draft.value) !== comparable(readOutcomeReasons(view.campaign.value?.view ?? null)));
  const { saved, markSaved } = useSavedNotice(dirty);
  const submit = () =>
    view.write(OUTCOME_REASONS_KEY, outcomeReasonsValue(draft.value)).then(
      () => {
        markSaved();
        return true;
      },
      () => false,
    );
  useSettingsReport({ dirty, saved, save: submit });
  return { view, draft, dirty, saved, submit };
}

export function useCampaignSave(campaignId: Id) {
  const create = useAction('create_campaign');
  const update = useAction('update_campaign');
  const action = computed(() => (toValue(campaignId) ? update : create));

  async function save(draft: CampaignDraft, original: Campaign | null): Promise<string> {
    const id = toValue(campaignId);
    if (!id) return create.run({ p_values: campaignValues(draft, null) });
    const values = campaignValues(draft, original);
    if (Object.keys(values).length) await update.run({ p_id: id, p_values: values });
    return id;
  }

  return {
    save,
    pending: computed(() => action.value.pending.value),
    error: computed(() => action.value.error.value),
    allowed: computed(() => action.value.allowed.value),
  };
}

export function usePipelineSave(options: ActionOptions<'save_pipeline'> = {}) {
  const save = useAction('save_pipeline', options);
  return { ...save, submit: (draft: PipelineDraft, pipelineId: string | null) => save.trigger({ p_values: pipelineValues(draft, pipelineId) }) };
}

export function useRulesSave(campaignId: Id, options: ActionOptions<'save_qualification_rules'> = {}) {
  const save = useAction('save_qualification_rules', options);
  return { ...save, submit: (rules: readonly RuleRow[]) => save.trigger({ p_campaign_id: toValue(campaignId) as string, p_rules: rulesPayload(rules) }) };
}

export function useSequenceSave(campaignId: Id, options: ActionOptions<'save_sequence_steps'> = {}) {
  const save = useAction('save_sequence_steps', options);
  return {
    ...save,
    submit: (steps: readonly StepRow[], families: readonly TemplateFamily[]) =>
      save.trigger({ p_campaign_id: toValue(campaignId) as string, p_steps: stepsPayload(steps, families) }),
  };
}

export function useTemplateSave(options: ActionOptions<'save_template'> = {}) {
  const save = useAction('save_template', options);
  return { ...save, submit: (draft: TemplateDraft) => save.trigger({ p_values: templateValues(draft) }) };
}
