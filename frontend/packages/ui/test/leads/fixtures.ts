import { render } from '@testing-library/vue';
import type { Json, ViewRow } from '@crm/core';
import { type BoardRow, type Crm } from '@crm/vue';
import { NoticeHost } from '../../src';
import { withStartStage } from '../../../vue/src/pipeline';
import type { Answer, ApiCall, Answering } from '../mockCrm';

export const CAMPAIGN_ID = 'camp-1';
const PIPELINE_ID = 'pipe-1';

const stage = (key: string, label: string, position: number, kind: string, isAutomatic: boolean): ViewRow<'stages'> => ({
  id: `stage-${key}`,
  pipeline_id: PIPELINE_ID,
  key,
  label,
  position,
  kind,
  is_automatic: isAutomatic,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
});

export const STAGE_ROWS: ViewRow<'stages'>[] = [
  stage('new', 'New', 0, 'open', false),
  stage('strong', 'Strong', 1, 'open', true),
  stage('needs_check', 'Needs check', 2, 'open', true),
  stage('qualified', 'Qualified', 3, 'open', false),
  stage('dead', 'Dead', 4, 'lost', true),
  stage('disqualified', 'Disqualified', 5, 'lost', false),
];

export const STAGES = withStartStage(STAGE_ROWS);

export function campaign(view: NonNullable<Json> = {}): ViewRow<'campaigns'> {
  return {
    id: CAMPAIGN_ID,
    name: 'Test campaign',
    status: 'active',
    pipeline_id: PIPELINE_ID,
    sender_identity_id: 'sender-1',
    scrape_profile_id: null,
    default_send_mode: 'draft_only',
    view,
    settings: {},
    archived_at: null,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    enrolled_count: 3,
    crawled_count: 2,
    contacted_count: 0,
    replied_count: 0,
    stage_counts: { new: 1, strong: 2, needs_check: 0, qualified: 4, dead: 1, disqualified: 0 },
  };
}

export function lead(index: number, overrides: Partial<BoardRow> = {}): BoardRow {
  return {
    id: `lead-${index}`,
    campaign_id: CAMPAIGN_ID,
    company_id: `company-${index}`,
    company_name: `Company ${index}`,
    domain: `company${index}.example`,
    contact_id: null,
    contact_name: null,
    contact_email: null,
    stage_id: 'stage-strong',
    stage_key: 'strong',
    stage_label: 'Strong',
    stage_position: 1,
    stage_kind: 'open',
    stage_is_automatic: true,
    outcome_reason: null,
    current_step_id: null,
    next_action_at: null,
    owner_id: null,
    source: 'manual',
    attributes: {},
    company_attributes: {},
    created_at: '2026-12-02T10:00:00Z',
    updated_at: '2026-12-02T10:00:00Z',
    crawl_status: 'done',
    crawl_error: null,
    crawl_finished_at: '2026-12-02T10:05:00Z',
    latest_jobs: null,
    latest_enrichments: null,
    ...overrides,
  };
}

export const BRAND_FIELD: ViewRow<'field_definitions'> = {
  id: 'field-brand',
  campaign_id: null,
  entity: 'company',
  key: 'brand_name',
  label: 'Brand name',
  type: 'text',
  options: {},
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
};

export interface BoardSetup {
  readonly rows?: readonly BoardRow[];
  readonly view?: NonNullable<Json>;
  readonly campaigns?: () => readonly ViewRow<'campaigns'>[];
  readonly board?: (call: ApiCall) => Answer | undefined;
  readonly rpc?: Answering;
}

export function boardHandler(setup: BoardSetup): Answering {
  return (call) => {
    if (call.kind === 'rpc') return setup.rpc?.(call);
    switch (call.name) {
      case 'campaigns':
        return { body: setup.campaigns ? setup.campaigns() : [campaign(setup.view ?? {})] };
      case 'stages':
        return { body: STAGE_ROWS, total: STAGE_ROWS.length };
      case 'field_definitions': {
        const entity = call.url.searchParams.get('entity');
        return { body: entity === 'eq.company' ? [BRAND_FIELD] : [] };
      }
      case 'enrichers':
        return { body: [{ id: 'enricher-1', name: 'Registry' }] };
      case 'campaign_board': {
        if (setup.board) return setup.board(call);
        const rows = setup.rows ?? [];
        const offset = Number(call.url.searchParams.get('offset') ?? 0);
        const limit = Number(call.url.searchParams.get('limit') ?? rows.length);
        return { body: rows.slice(offset, offset + limit), total: rows.length };
      }
      default:
        return undefined;
    }
  };
}

export function showNotices(crm: Crm) {
  render(NoticeHost, { global: { plugins: [crm] } });
}
