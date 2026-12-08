export { browserWorkspaceMemory, createCrm, useCrm, useSession, type Crm, type CrmOptions } from './plugin';
export type { SessionStore } from './sessionStore';
export { useCrmQuery, type CrmQueryContext, type CrmQueryOptions } from './useCrmQuery';
export { useCappedView, usePagedView, useRow, useView, type CappedSpec, type PagedSpec, type ViewOptions, type ViewSpec } from './useView';
export { useJob } from './useJob';
export { useNotices, type Notice, type NoticeAction, type NoticeInput, type NoticeTone } from './notices';
export { useLatestJobs, type LatestJobsOptions } from './useLatestJobs';
export { combineReads, type Read } from './combineReads';
export { useAction, type ActionOptions } from './useAction';
export { useBulkAction, type BulkFailure, type BulkResult, type BulkSuccess } from './useBulkAction';
export { fieldChoices, fieldType, useFieldDefinitions, type FieldDefinition, type FieldEntity, type FieldType } from './useFields';
export { useDraft, type DraftOptions, type Rebase } from './useDraft';
export { STAGE_KINDS, usePipelineStages, withStartStage, type PipelineStage, type StageKind } from './pipeline';

export { OUTCOME_REASONS_KEY, outcomeReasonsOf, PRESETS_KEY, type OutcomeReason, type OutcomeReasons } from './campaign/campaignView';
export { useCampaign, useCampaignView } from './campaign/useCampaign';
export { parseStageCounts, useCampaignStages } from './campaign/useCampaignStages';
export { useStageMove, type ReasonRequest, type StageMove, type StageMoveOptions, type StageMoveTarget } from './campaign/useStageMove';
export {
  DEFAULT_BOARD_SORT,
  parseSort,
  toggleSort,
  type BoardColumn,
  type BoardFilter,
  type BoardOrder,
  type BoardRow,
} from './campaign/board';

export { crawlState, enrichmentStates, type EnrichmentState, type JobState } from './leads/leadStatus';
export type { LeadPreset } from './leads/presets';
export { isInProgressStage, isTriageStage, selectStages, stageKeys, sumCounts, type StageFilter, type StageMatch, type StagePredicate } from './leads/stages';
export { useCampaignBoard, type CampaignBoardOptions } from './leads/useCampaignBoard';
export { useLeadPresets } from './leads/useLeadPresets';

export { contactCandidates, type CandidateSources, type ContactCandidate } from './review/contactCandidates';
export {
  crawlScreenshots,
  SITE_LINK_TYPES,
  siteHome,
  siteLinks,
  useLatestCrawl,
  useSiteLinkRules,
  type CrawlRun,
  type CrawlScreenshot,
  type SiteLink,
  type SiteLinkRule,
  type SiteLinkType,
} from './review/crawl';
export { useEnricherRun } from './review/useEnricherRun';
export {
  DEFAULT_REVIEW_KEYS,
  useKeyboardShortcuts,
  useReviewShortcuts,
  type ReviewAction,
  type ReviewKeys,
  type ShortcutHandlers,
  type ShortcutOptions,
} from './review/useKeyboardShortcuts';
export { useLeadCursor, type CursorLead, type LeadCursorOptions } from './review/useLeadCursor';
export {
  REVIEW_OUTCOME_ORDER,
  useReviewSession,
  type ContactMissing,
  type ReviewDecision,
  type ReviewOutcome,
  type ReviewOutcomes,
  type ReviewScope,
  type ReviewSession,
  type ReviewSessionOptions,
} from './review/useReviewSession';
export { useSignedScreenshots } from './review/useSignedScreenshots';
export { useUnsavedGuard, type UnsavedSource } from './review/useUnsavedGuard';

export { dealTotals, useDealBoard, type DealCard, type DealColumn, type DealStage, type DealTotal } from './outreach/deals';
export {
  approveMode,
  MESSAGE_STATES,
  missingPlaceholders,
  nextWorkingMorning,
  parseScheduleInput,
  sendChoices,
  useMessageCounts,
  useMessageQueue,
  useSendJob,
  type ApproveKind,
  type ApproveMode,
  type MessageCounts,
  type MessageRow,
  type MessageState,
  type ScheduleInput,
  type ScheduleProblem,
  type SendChoice,
} from './outreach/messages';
export { DEFAULT_MAP_AREA, MAP_MAX_ZOOM, MAP_MIN_ZOOM, mapAreaLocation, useMapArea, type MapArea } from './outreach/mapArea';
export { enrollmentsOf, isKnown, MAPS_SOURCE, otherCampaigns, PASTED_SOURCE, useMapsSearch, type KnownCompany, type MapsResult, type OtherCampaign } from './outreach/useMapsSearch';

export { BUILT_IN_COMPANY_FIELD_KEYS, useCompanyFields, type ShownField } from './company/companyFields';
export { useFacts, type FactRow } from './company/facts';
export { useTimeline, useTimelineLabels, type TimelineLabels, type TimelineRow, type TimelineSubject } from './company/timeline';
export { useCompanyData } from './company/useCompanyData';

export {
  useBackfillJobs,
  useCampaignHasLeads,
  useCampaigns,
  useCurrentWorkspace,
  useEnrichers,
  usePipelines,
  useQualificationRules,
  useScrapeProfiles,
  useSenderIdentities,
  useSequenceSteps,
  useSignals,
  useSuppressions,
  useTemplates,
  useWebhooks,
  type PipelineKind,
  type TemplateFamily,
  type TemplateVersion,
} from './settings/settingsViews';
export { fillTemplate, invalidPlaceholders, placeholdersIn, unfilledPlaceholders, type TemplatePart } from './settings/placeholders';
export { providePageSave, useGuardedChoice, usePageSave, useSettingsReport, useSettingsScope, type SettingsReport } from './settings/settingsScope';
export { useProblemFlags, useSavedNotice } from './settings/useFormChecks';
export { useLeadPreview } from './settings/useLeadPreview';
export { useRecordDraft } from './settings/useRecordDraft';
export { useRecordEditor, type RecordEditorOptions, type SaveRpc } from './settings/useRecordEditor';
export {
  useCampaignSave,
  useEnricherEditor,
  useOutcomeReasonsEditor,
  usePipelineSave,
  useRulesSave,
  useScrapeProfileEditor,
  useSequenceSave,
  useSignalEditor,
  useTemplateSave,
  useWebhookEditor,
  useWorkspaceSettingsEditor,
} from './settings/editors';
export { moveItem, removeItem } from './settings/listEdit';
export {
  campaignToDraft,
  fieldOfServerError,
  fillEmptyChoices,
  newCampaignDraft,
  validateCampaign,
  withoutUnknownStages,
  type Campaign,
  type CampaignDraft,
  type CampaignErrors,
  type CampaignField,
  type CampaignProblem,
  type CampaignSeed,
  type StageSetting,
} from './settings/campaignDraft';
export { blankOutcomeReason, isOutcomeStage, type OutcomeReasonRow } from './settings/outcomeReasons';
export { signalErrors, type SignalDraft, type SignalProblem } from './settings/signalDraft';
export { isPublicHttpsUrl, type WebhookDraft } from './settings/webhookDraft';
export type { EnricherDraft } from './settings/enricherDraft';
export { scrapeProfileBase, type ScrapeProfileDraft } from './settings/scrapeProfileDraft';
export { blankStep, sequenceWarnings, stepProblem, stepsToDraft, type SequenceWarning, type StepProblem, type StepRow } from './settings/sequenceDraft';
export { templateToDraft, validateTemplate, type TemplateDraft, type TemplateErrors, type TemplateProblem } from './settings/templateDraft';
export {
  blankStage,
  campaignsUsingKeys,
  pipelineErrors,
  pipelineToDraft,
  pipelineWarnings,
  removedStageKeys,
  stageKeyError,
  type PipelineDraft,
  type PipelineProblem,
  type PipelineWarning,
  type StageKeyProblem,
  type StageRow,
} from './settings/stagesDraft';
export { blankRule, rulesComparable, rulesToDraft, type RuleRow } from './settings/rulesDraft';
export {
  blankTest,
  emptyBuilder,
  fromBuilder,
  testProblem,
  toBuilder,
  type BuilderState,
  type MatchMode,
  type TestProblem,
  type TestRow,
  type ValueType,
} from './settings/conditionModel';
