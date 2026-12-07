import type { Answering, ApiCall } from '../mockCrm';
import { campaign, STAGE_ROWS } from '../leads/fixtures';

export interface ViewFailure {
  readonly failure: { readonly status: number; readonly body: unknown };
}

export type ViewAnswer = readonly unknown[] | ViewFailure | ((url: URL) => readonly unknown[]);

export const viewFailure = (code = 'XX000', message = 'boom'): ViewFailure => ({
  failure: { status: 500, body: { code, message, details: '', hint: null } },
});

export function viewRoutes(views: Readonly<Record<string, ViewAnswer>>, storage: Readonly<Record<string, string>> = {}): Answering {
  return ({ url, init }) => {
    if (url.pathname.startsWith('/storage/v1/object/sign/')) {
      const { paths } = JSON.parse(String(init?.body ?? '{}')) as { paths: string[] };
      return {
        status: 200,
        body: paths.map((path) => (storage[path] ? { path, signedURL: storage[path], error: null } : { path, signedURL: null, error: 'not found' })),
      };
    }
    const answer = views[url.pathname.replace('/rest/v1/', '')];
    if (answer === undefined) return undefined;
    if (typeof answer === 'function') return { status: 200, body: answer(url) };
    if ('failure' in answer) return answer.failure;
    return { status: 200, body: answer };
  };
}

export const withCrm = (crm: object) => ({ global: { plugins: [crm as never] } });

export interface SessionLead {
  readonly id: string;
  readonly company_id: string;
  readonly company_name: string;
  readonly domain: null;
  readonly stage_key: string;
  readonly stage_label: string;
  readonly contact_id: string | null;
  readonly outcome_reason: string | null;
}

export const sessionLead = (id: string, overrides: Partial<SessionLead> = {}): SessionLead => ({
  id,
  company_id: `co-${id}`,
  company_name: id.toUpperCase(),
  domain: null,
  stage_key: 'strong',
  stage_label: 'Strong',
  contact_id: `contact-${id}`,
  outcome_reason: null,
  ...overrides,
});

export interface Rows {
  current: SessionLead[];
}

export function sessionApi(rows: Rows, total?: number): Answering {
  return ({ name }) => {
    if (name === 'campaigns') return { body: [campaign({ outcome_reasons: { disqualified: { required: true } } })] };
    if (name === 'stages') return { body: STAGE_ROWS, total: STAGE_ROWS.length };
    if (name === 'campaign_board') return { body: rows.current, ...(total === undefined ? {} : { total }) };
    return undefined;
  };
}

export function removeMoved(rows: Rows) {
  return (call: ApiCall) => {
    if (call.body.p_stage_key !== 'strong') rows.current = rows.current.filter((row) => row.id !== call.body.p_enrollment_id);
    return undefined;
  };
}
