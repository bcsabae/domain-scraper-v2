import { describe, expect, it } from 'vitest';
import { nextTick, ref } from 'vue';
import { fillEmptyChoices, newCampaignDraft, useDraft, useProblemFlags, useSavedNotice, type TemplateVersion } from '../../src';
import { groupTemplates } from '../../src/settings/settingsViews';

const version = (key: string, number: number, active: boolean) => ({ id: `${key}-${number}`, key, version: number, active }) as TemplateVersion;

describe('useDraft', () => {
  it('follows the source until edited, and keeps edits when the source changes', async () => {
    const source = ref({ name: 'A' });
    const { draft, dirty } = useDraft(source, (s) => ({ ...s }));
    expect(draft.value).toEqual({ name: 'A' });
    source.value = { name: 'B' };
    await nextTick();
    expect(draft.value).toEqual({ name: 'B' });
    draft.value.name = 'Mine';
    expect(dirty.value).toBe(true);
    source.value = { name: 'C' };
    await nextTick();
    expect(draft.value).toEqual({ name: 'Mine' });
  });

  it('starts over when the identity changes', async () => {
    const id = ref('1');
    const source = ref({ name: 'A' });
    const { draft, reset } = useDraft(source, (s) => ({ ...s }), { identity: id });
    draft.value.name = 'Mine';
    id.value = '2';
    await nextTick();
    expect(draft.value).toEqual({ name: 'A' });
    draft.value.name = 'Other';
    reset();
    expect(draft.value).toEqual({ name: 'A' });
  });
});

describe('form checks', () => {
  it('collects problems per key', () => {
    const flags = useProblemFlags();
    flags.report('a')(['x']);
    flags.report('b')([]);
    expect(flags.any.value).toBe(true);
    flags.report('a')([]);
    expect(flags.any.value).toBe(false);
  });

  it('shows saved until the next edit', async () => {
    const dirty = ref(false);
    const notice = useSavedNotice(dirty);
    notice.markSaved();
    expect(notice.saved.value).toBe(true);
    dirty.value = true;
    await nextTick();
    expect(notice.saved.value).toBe(false);
  });
});

describe('groupTemplates', () => {
  it('groups versions by key, newest first, with the active one', () => {
    const families = groupTemplates([version('b', 1, true), version('a', 1, false), version('a', 2, true)]);
    expect(families.map((f) => [f.key, f.versions.map((v) => v.version), f.active?.version])).toEqual([
      ['a', [2, 1], 2],
      ['b', [1], 1],
    ]);
  });

  it('rebases a draft key by key when asked to', async () => {
    const source = ref({ a: 1, b: 1 });
    const keepEdited = (draft: { a: number; b: number }, previous: { a: number; b: number }, next: { a: number; b: number }) => ({
      a: draft.a === previous.a ? next.a : draft.a,
      b: draft.b === previous.b ? next.b : draft.b,
    });
    const { draft } = useDraft(source, (s) => ({ ...s }), { rebase: keepEdited });
    draft.value.a = 5;
    source.value = { a: 2, b: 2 };
    await nextTick();
    expect(draft.value).toEqual({ a: 5, b: 2 });
  });
});

describe('newCampaignDraft', () => {
  const seed = (pipeline: string, sender: string, created: string, archived: string | null = null) => ({
    pipeline_id: pipeline,
    sender_identity_id: sender,
    created_at: created,
    archived_at: archived,
  });

  it('starts from the newest campaign that is not archived', () => {
    const campaigns = [seed('p1', 's1', '2026-01-01'), seed('p2', 's2', '2026-03-01'), seed('p3', 's3', '2026-05-01', '2026-06-01')];
    expect(newCampaignDraft(campaigns, ['p1', 'p2', 'p3'], ['s1', 's2', 's3'])).toMatchObject({ pipeline_id: 'p2', sender_identity_id: 's2', name: '' });
  });

  it('falls back to the only option when the newest choice no longer exists', () => {
    expect(newCampaignDraft([seed('gone', 'gone', '2026-01-01')], ['p1'], ['s1'])).toMatchObject({ pipeline_id: 'p1', sender_identity_id: 's1' });
  });

  it('leaves the choice empty when there are several options and no campaign yet', () => {
    expect(newCampaignDraft([], ['p1', 'p2'], ['s1', 's2'])).toMatchObject({ pipeline_id: '', sender_identity_id: '' });
  });

  it('fills a pipeline or sender that arrives after the user started typing, keeping what they typed', () => {
    const typed = { ...newCampaignDraft([], [], []), name: 'Winter' };
    const next = newCampaignDraft([], ['p1'], ['s1']);
    expect(fillEmptyChoices(typed, typed, next)).toMatchObject({ name: 'Winter', pipeline_id: 'p1', sender_identity_id: 's1' });
    expect(fillEmptyChoices({ ...typed, pipeline_id: 'mine' }, typed, next).pipeline_id).toBe('mine');
  });
});
