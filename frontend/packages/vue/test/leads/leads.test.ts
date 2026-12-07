import { describe, expect, it } from 'vitest';
import type { ViewRow } from '@crm/core';
import { crawlState, enrichmentStates, isInProgressStage, isTriageStage, parseSort, selectStages, stageKeys, sumCounts, toggleSort } from '../../src';
import { boardFilters, boardOrder, formatSort } from '../../src/campaign/board';
import { parseStageCounts } from '../../src/campaign/useCampaignStages';
import { presetsForTable, readPresets, withoutPreset, withPreset } from '../../src/leads/presets';
import { withStartStage } from '../../src/pipeline';

const stage = (key: string, position: number, kind: string, isAutomatic = false): ViewRow<'stages'> => ({
  id: key,
  pipeline_id: 'p',
  key,
  label: key,
  position,
  kind,
  is_automatic: isAutomatic,
  created_at: '',
  updated_at: '',
});

const stages = withStartStage([
  stage('qualified', 3, 'open'),
  stage('lost_early', 0, 'lost'),
  stage('new', 1, 'open'),
  stage('strong', 2, 'open', true),
  stage('dead', 5, 'lost', true),
  stage('handed', 4, 'won'),
]);

describe('stages', () => {
  it('orders by position and marks the first open stage as the start', () => {
    expect(stages.map((s) => [s.key, s.isStart])).toEqual([
      ['lost_early', false],
      ['new', true],
      ['strong', false],
      ['qualified', false],
      ['handed', false],
      ['dead', false],
    ]);
  });

  it('selects the triage and in-progress stages', () => {
    expect(stageKeys(selectStages(stages, isTriageStage))).toEqual(['new', 'strong', 'dead']);
    expect(stageKeys(selectStages(stages, isInProgressStage))).toEqual(['qualified']);
  });

  it('selects by keys, kinds and automatic, all of them together', () => {
    expect(stageKeys(selectStages(stages, { keys: ['new', 'dead'] }))).toEqual(['new', 'dead']);
    expect(stageKeys(selectStages(stages, { kinds: ['lost'] }))).toEqual(['lost_early', 'dead']);
    expect(stageKeys(selectStages(stages, { kinds: ['lost'], automatic: false }))).toEqual(['lost_early']);
  });

  it('reads stage counts and sums them', () => {
    const counts = parseStageCounts({ new: 2, strong: 3, broken: 'x' });
    expect(counts).toEqual({ new: 2, strong: 3 });
    expect(sumCounts(counts, ['new', 'strong', 'dead'])).toBe(5);
    expect(parseStageCounts(null)).toEqual({});
    expect(parseStageCounts([1])).toEqual({});
  });
});

describe('board query', () => {
  it('parses and formats sort text, dropping unknown columns', () => {
    expect(parseSort('stage_position, updated_at.desc,nope,company_name.asc')).toEqual([
      { column: 'stage_position', ascending: true },
      { column: 'updated_at', ascending: false },
      { column: 'company_name', ascending: true },
    ]);
    expect(formatSort(parseSort('updated_at.desc,domain'))).toBe('updated_at.desc,domain');
    expect(parseSort(null)).toEqual([]);
  });

  it('toggles a column: ascending first, then descending, with the company name second', () => {
    expect(toggleSort('stage_position,company_name', 'domain')).toBe('domain,company_name');
    expect(toggleSort('domain,company_name', 'domain')).toBe('domain.desc,company_name');
    expect(toggleSort('domain.desc,company_name', 'domain')).toBe('domain,company_name');
    expect(toggleSort('domain,company_name', 'company_name')).toBe('company_name');
    expect(toggleSort('company_name', 'company_name')).toBe('company_name.desc');
  });

  it('falls back to the default sort and always ends with the id', () => {
    expect(boardOrder('')).toEqual([{ column: 'stage_position', ascending: true }, { column: 'company_name', ascending: true }, { column: 'id' }]);
    expect(boardOrder('id.desc')).toEqual([{ column: 'id', ascending: false }]);
  });

  it('builds the campaign, stage and extra filters', () => {
    expect(boardFilters('c1', null)).toEqual([{ column: 'campaign_id', op: 'eq', value: 'c1' }]);
    expect(boardFilters('c1', ['new'], [{ column: 'crawl_status', op: 'is', value: null }])).toEqual([
      { column: 'campaign_id', op: 'eq', value: 'c1' },
      { column: 'stage_key', op: 'in', value: ['new'] },
      { column: 'crawl_status', op: 'is', value: null },
    ]);
  });
});

describe('presets', () => {
  const view = { other: 1, presets: [{ name: 'A', columns: ['x'], sort: 'domain' }, { name: '', columns: [] }, { name: 'B', columns: 'bad' }, 'junk'] };

  it('reads only valid presets', () => {
    expect(readPresets(view)).toEqual([{ name: 'A', columns: ['x'], sort: 'domain' }]);
    expect(readPresets(null)).toEqual([]);
    expect(readPresets({ presets: {} })).toEqual([]);
  });

  it('adds or replaces a preset by name and drops invalid entries', () => {
    expect(withPreset(view.presets, { name: ' B ', columns: ['y'] })).toEqual([{ name: 'A', columns: ['x'], sort: 'domain' }, { name: 'B', columns: ['y'] }]);
    expect(withPreset(view.presets, { name: 'A', columns: ['z'], sort: 'updated_at.desc' })).toEqual([{ name: 'A', columns: ['z'], sort: 'updated_at.desc' }]);
    expect(withPreset(undefined, { name: 'A', columns: [] })).toEqual([{ name: 'A', columns: [] }]);
  });

  it('removes a preset', () => {
    expect(withoutPreset(view.presets, 'A')).toEqual([]);
  });

  describe('per table', () => {
    const stored = [
      { name: 'Shared', columns: ['a'] },
      { name: 'Mine', columns: ['b'], table: 'triage' },
      { name: 'Theirs', columns: ['c'], table: 'in_progress' },
      { name: 'Shared', columns: ['d'], table: 'triage' },
    ];

    it('reads the table id and keeps old entries without one', () => {
      expect(readPresets({ presets: stored })).toEqual(stored);
      expect(readPresets({ presets: [{ name: 'X', columns: [], table: '' }] })).toEqual([{ name: 'X', columns: [] }]);
    });

    it('shows a table its own presets and the shared ones, its own winning on a name clash', () => {
      const presets = readPresets({ presets: stored });
      expect(presetsForTable(presets, 'triage').map((p) => p.columns)).toEqual([['b'], ['d']]);
      expect(presetsForTable(presets, 'in_progress').map((p) => p.name)).toEqual(['Shared', 'Theirs']);
      expect(presetsForTable(presets, null).map((p) => p.name)).toEqual(['Shared']);
    });

    it('replaces and removes only within the same table', () => {
      expect(withPreset(stored, { name: 'Mine', columns: ['z'], table: 'in_progress' })).toEqual([...stored, { name: 'Mine', columns: ['z'], table: 'in_progress' }]);
      expect(withPreset(stored, { name: 'Mine', columns: ['z'], table: 'triage' })).toEqual([stored[0], stored[2], stored[3], { name: 'Mine', columns: ['z'], table: 'triage' }]);
      expect(withoutPreset(stored, 'Shared', 'triage')).toEqual([stored[0], stored[1], stored[2]]);
      expect(withoutPreset(stored, 'Shared')).toEqual([stored[1], stored[2], stored[3]]);
    });
  });
});

describe('lead status', () => {
  const row = { crawl_status: 'done', crawl_error: null, crawl_finished_at: '2026-12-02T10:00:00Z', latest_jobs: null };

  it('shows the saved crawl when no job is newer', () => {
    expect(crawlState(row)).toEqual({ status: 'done', error: null });
    expect(crawlState({ ...row, latest_jobs: { crawl: { status: 'dead', last_error: 'old', updated_at: '2026-12-01T00:00:00Z' } } })).toEqual({ status: 'done', error: null });
  });

  it('shows a waiting or running crawl job', () => {
    expect(crawlState({ ...row, latest_jobs: { crawl: { status: 'queued', last_error: 'timeout', updated_at: '2026-12-01T00:00:00Z' } } })).toEqual({ status: 'queued', error: 'timeout' });
  });

  it('shows a crawl job that died after the last saved crawl', () => {
    expect(crawlState({ ...row, latest_jobs: { crawl: { status: 'dead', last_error: 'worker gone', updated_at: '2026-12-03T00:00:00Z' } } })).toEqual({ status: 'dead', error: 'worker gone' });
    expect(crawlState({ ...row, crawl_status: null, crawl_finished_at: null, latest_jobs: { crawl: { status: 'failed', last_error: 'x' } } })).toEqual({ status: 'failed', error: 'x' });
  });

  it('lists enrichments by name', () => {
    expect(
      enrichmentStates({
        latest_enrichments: {
          b: { name: 'Zeta', kind: 'ai_prompt', status: 'failed', last_error: 'timeout' },
          a: { name: 'Alpha', kind: 'registry', status: 'done', last_error: null },
          c: 'junk',
        },
      }),
    ).toEqual([
      { enricherId: 'a', name: 'Alpha', kind: 'registry', status: 'done', error: null },
      { enricherId: 'b', name: 'Zeta', kind: 'ai_prompt', status: 'failed', error: 'timeout' },
    ]);
    expect(enrichmentStates({ latest_enrichments: null })).toEqual([]);
  });
});
