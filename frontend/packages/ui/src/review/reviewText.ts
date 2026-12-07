import type { ContactMissing, CursorLead, ReviewDecision } from '@crm/vue';

export function leadName(lead: Pick<CursorLead, 'company_name' | 'domain'>): string {
  return lead.company_name ?? lead.domain ?? 'This lead';
}

const stageName = (stageKey: string, stage: { readonly label: string } | null) => stage?.label ?? stageKey;

export function decisionText(decision: ReviewDecision): string {
  return `${leadName(decision.lead)} moved to ${stageName(decision.stageKey, decision.stage)}.`;
}

export function undoneText(decision: ReviewDecision): string {
  return `${leadName(decision.lead)} is back in ${decision.lead.stage_label}.`;
}

export function undoFailedText(decision: ReviewDecision): string {
  return `${leadName(decision.lead)} could not be moved back to ${decision.lead.stage_label}.`;
}

export function contactMissingText(missing: ContactMissing): string {
  return `Pick a contact for ${leadName(missing.lead)} before moving it to ${stageName(missing.stageKey, missing.stage)}.`;
}
