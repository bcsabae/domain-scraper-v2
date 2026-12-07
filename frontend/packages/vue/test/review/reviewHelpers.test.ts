import { describe, expect, it } from 'vitest';
import {
  approveMode,
  isKnown,
  knownCompany,
  profileLinkRules,
  companyValue,
  crawlScreenshots,
  cursorIndex,
  dealColumns,
  DEFAULT_SITE_LINK_RULES,
  factsByField,
  followUpStepIds,
  messageStateQuery,
  missingPlaceholders,
  otherCampaigns,
  parseScheduleInput,
  reviewHandlers,
  sendChoices,
  siteHome,
  siteLinks,
  timelineSummary,
} from '../../src';

const run = {
  screenshots: [
    { url: 'https://shop.example/', kind: 'home', path: 'ws/job/home.jpg', w: 1280, h: 800 },
    { url: 'javascript:alert(1)', kind: 'product', path: 'ws/job/product.jpg' },
    { kind: 'broken' },
  ],
  extracts: {
    contacts: [{ email: 'a@shop.example', page_url: 'https://shop.example/kapcsolat' }],
    generic_contacts: [{ email: 'info@shop.example', page_url: 'https://shop.example/contact-us' }],
    'xx.phones': [{ phone: '+1', page_url: 'javascript:void(0)' }],
    other: [{ email: 'x@y.example', page_url: 'https://shop.example/aszf' }],
  },
};

describe('crawl helpers', () => {
  it('reads screenshots and drops unsafe page links', () => {
    expect(crawlScreenshots(run)).toEqual([
      { kind: 'home', path: 'ws/job/home.jpg', pageUrl: 'https://shop.example/', width: 1280, height: 800 },
      { kind: 'product', path: 'ws/job/product.jpg', pageUrl: null, width: null, height: null },
    ]);
  });

  it('finds quick links by configurable path rules, http(s) only', () => {
    expect(siteLinks(run, DEFAULT_SITE_LINK_RULES)).toEqual([{ label: 'Contact', url: 'https://shop.example/contact-us' }]);
    expect(siteLinks(run, [{ label: 'Kapcsolat', pattern: /kapcsolat/ }, { label: 'ÁSZF', pattern: /aszf/ }])).toEqual([
      { label: 'Kapcsolat', url: 'https://shop.example/kapcsolat' },
      { label: 'ÁSZF', url: 'https://shop.example/aszf' },
    ]);
    expect(siteLinks(null, DEFAULT_SITE_LINK_RULES)).toEqual([]);
  });

  it('builds the home link from the crawled identifier', () => {
    expect(siteHome('shop.example')).toBe('https://shop.example');
    expect(siteHome('http://shop.example/')).toBe('http://shop.example/');
    expect(siteHome(null)).toBeNull();
  });
});

describe('fields and facts', () => {
  it('reads built-in columns and custom attributes', () => {
    const row = { attributes: { brand_name: 'Brand' }, legal_name: 'Legal Ltd' };
    expect(companyValue(row, 'legal_name')).toBe('Legal Ltd');
    expect(companyValue(row, 'brand_name')).toBe('Brand');
    expect(companyValue(row, 'missing')).toBeNull();
  });

  it('orders facts per field by priority, then newest', () => {
    const fact = (id: string, priority: number, observed: string) => ({ id, field_key: 'legal_name', value: id, source: 'x', source_url: null, observed_at: observed, priority });
    const grouped = factsByField([fact('old-manual', 5, '2026-01-01'), fact('registry', 3, '2026-06-01'), fact('new-manual', 5, '2026-03-01')]);
    expect(grouped.get('legal_name')?.map((f) => f.id)).toEqual(['new-manual', 'old-manual', 'registry']);
  });
});

describe('lead cursor', () => {
  it('follows the current id, or stays at the same position when it left the list', () => {
    expect(cursorIndex(['a', 'b', 'c'], { currentId: 'b', lastIndex: 0 })).toBe(1);
    expect(cursorIndex(['a', 'c'], { currentId: 'b', lastIndex: 1 })).toBe(1);
    expect(cursorIndex(['a'], { currentId: 'b', lastIndex: 4 })).toBe(0);
    expect(cursorIndex([], { currentId: null, lastIndex: 0 })).toBe(-1);
  });
});

describe('keyboard shortcut map', () => {
  it('maps the default keys to the given actions only', () => {
    const qualify = () => undefined;
    const next = () => undefined;
    expect(reviewHandlers({ qualify, next })).toEqual({ q: qualify, n: next });
    expect(reviewHandlers({ qualify }, { qualify: 'K', disqualify: 'd', alternative: 'a', next: 'ArrowRight', previous: 'ArrowLeft' })).toEqual({ k: qualify });
  });
});

describe('message states', () => {
  it('filters drafts without follow-up steps, and follow-ups by their steps', () => {
    expect(messageStateQuery('drafts', ['s2']).or).toBe('step_id.is.null,step_id.not.in.(s2)');
    expect(messageStateQuery('drafts', []).or).toBeUndefined();
    expect(messageStateQuery('follow_ups', ['s2', 's3']).filters).toContainEqual({ column: 'step_id', op: 'in', value: ['s2', 's3'] });
    expect(messageStateQuery('queued', []).filters).toContainEqual({ column: 'status', op: 'in', value: ['approved', 'scheduled'] });
    expect(messageStateQuery('replies', []).filters).toEqual([{ column: 'direction', op: 'eq', value: 'in' }]);
  });

  it('treats every step after the first of a campaign as a follow-up', () => {
    expect(
      followUpStepIds([
        { id: 'a2', campaign_id: 'A', position: 2 },
        { id: 'a1', campaign_id: 'A', position: 1 },
        { id: 'b5', campaign_id: 'B', position: 5 },
        { id: 'a3', campaign_id: 'A', position: 3 },
      ]),
    ).toEqual(['a2', 'a3']);
  });

  it('offers send choices by status', () => {
    expect(sendChoices({ status: 'draft', direction: 'out' })).toEqual(['approve', 'gmail_draft', 'send_now', 'schedule', 'mark_sent']);
    expect(sendChoices({ status: 'approved', direction: 'out' })).toEqual(['gmail_draft', 'send_now', 'schedule', 'mark_sent']);
    expect(sendChoices({ status: 'scheduled', direction: 'out' })).toEqual(['gmail_draft', 'send_now', 'schedule', 'unschedule', 'mark_sent']);
    expect(sendChoices({ status: 'sent', direction: 'out' })).toEqual([]);
    expect(sendChoices({ status: 'received', direction: 'in' })).toEqual([]);
  });

  it('validates the schedule time', () => {
    const now = new Date(2026, 11, 7, 10, 0);
    expect(parseScheduleInput('', now)).toEqual({ ok: false, reason: 'Choose a date and time.' });
    expect(parseScheduleInput('2026-02-30T10:00', now)).toEqual({ ok: false, reason: 'Choose a date and time.' });
    expect(parseScheduleInput('2026-12-07T09:59', now)).toEqual({ ok: false, reason: 'Choose a time in the future.' });
    expect(parseScheduleInput('2026-12-08T08:30', now)).toEqual({ ok: true, sendAt: new Date(2026, 11, 8, 8, 30).toISOString() });
  });

  it('reads the missing placeholder keys', () => {
    expect(missingPlaceholders('brand_name, greeting_name,')).toEqual(['brand_name', 'greeting_name']);
    expect(missingPlaceholders('')).toEqual([]);
  });
});

describe('timeline, deals and maps', () => {
  it('summarises timeline entries', () => {
    expect(timelineSummary({ type: 'note', payload: { text: 'Called' } })).toBe('Called');
    expect(timelineSummary({ type: 'enrollment.stage_changed', payload: { from_stage_key: 'new', to_stage_key: 'qualified', reason: null } })).toBe('Moved from new to qualified');
    expect(timelineSummary({ type: 'fields.changed', payload: { source: 'manual', changes: { brand_name: {} } } })).toBe('Changed brand_name (manual)');
    expect(timelineSummary({ type: 'deal.closed', payload: { won: false, reason: 'budget' } })).toBe('Deal lost (budget)');
    expect(timelineSummary({ type: 'custom.thing', payload: {} })).toBe('custom.thing');
  });

  it('groups open deals into open stage columns', () => {
    const stages = [
      { id: '2', key: 'negotiation', label: 'Negotiation', kind: 'open', position: 2 },
      { id: '1', key: 'proposal', label: 'Proposal', kind: 'open', position: 1 },
      { id: '3', key: 'won', label: 'Won', kind: 'won', position: 3 },
    ];
    const deal = (id: string, stage: string, value: number | null) => ({ id, name: id, company_id: 'c', company_name: 'C', stage_key: stage, stage_label: stage, value, currency: null, expected_close: null, pipeline_id: 'p' });
    const columns = dealColumns(stages, [deal('d1', 'proposal', 100), deal('d2', 'negotiation', null), deal('d3', 'proposal', 50)]);
    expect(columns.map((c) => [c.stage.key, c.deals.map((d) => d.id), c.total])).toEqual([
      ['proposal', ['d1', 'd3'], 150],
      ['negotiation', ['d2'], 0],
    ]);
  });

  it('lists the other campaigns of a known company', () => {
    expect(
      otherCampaigns(
        [
          { campaign_id: 'this', campaign_name: 'This' },
          { campaign_id: 'old', campaign_name: 'Old one', stage_label: 'Contacted' },
        ],
        'this',
      ),
    ).toEqual([{ campaignId: 'old', campaignName: 'Old one', stageLabel: 'Contacted' }]);
    expect(otherCampaigns(null, 'this')).toEqual([]);
  });
});

describe('review fixes', () => {
  it('builds link rules from the profile page types, falling back per type, skipping bad patterns', () => {
    const rules = profileLinkRules({ page_classification: { rules: [{ pattern: '/(kapcsolat|contact)', type: 'contact' }, { pattern: '/aszf', type: 'terms' }, { pattern: '([', type: 'terms' }] } });
    expect(rules.map((r) => r.label)).toEqual(['Contact', 'Imprint', 'Terms']);
    expect(rules[0]?.pattern.test('/kapcsolat')).toBe(true);
    expect(rules[1]?.pattern.test('/impressum')).toBe(true);
    expect(rules[2]?.pattern.test('/ASZF')).toBe(true);
    expect(profileLinkRules(null).map((r) => r.pattern.source)).toEqual(DEFAULT_SITE_LINK_RULES.map((r) => r.pattern.source));
  });

  it('names Approve after the campaign send mode', () => {
    expect(approveMode(null)).toEqual({ label: 'Approve', sends: false, delayMinutes: 0, known: true });
    expect(approveMode(null, true)).toEqual({ label: 'Approve', sends: true, delayMinutes: 0, known: false });
    expect(approveMode({ default_send_mode: 'draft_only', settings: {} })).toMatchObject({ label: 'Approve: Gmail draft', sends: false });
    expect(approveMode({ default_send_mode: 'scheduled', settings: {} })).toEqual({ label: 'Approve: send now', sends: true, delayMinutes: 0, known: true });
    expect(approveMode({ default_send_mode: 'scheduled', settings: { send_delay_minutes: 15 } })).toEqual({ label: 'Approve: send in 15 min', sends: true, delayMinutes: 15, known: true });
  });

  it('treats companies created before the search, or in other campaigns, as known', () => {
    const started = '2026-12-07T09:00:00Z';
    expect(isKnown(knownCompany({ enrollments: [], created_at: '2026-12-01T00:00:00Z' }, 'c', started))).toBe(true);
    expect(isKnown(knownCompany({ enrollments: [], created_at: '2026-12-07T09:00:01Z' }, 'c', started))).toBe(false);
    expect(isKnown(knownCompany({ enrollments: [{ campaign_id: 'other' }], created_at: '2026-12-07T09:00:01Z' }, 'c', started))).toBe(true);
    expect(isKnown(undefined)).toBe(false);
  });

  it('lists failed and cancelled emails', () => {
    expect(messageStateQuery('failed', []).filters).toContainEqual({ column: 'status', op: 'in', value: ['failed', 'cancelled'] });
  });
});
