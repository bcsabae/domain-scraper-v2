import { describe, expect, it } from 'vitest';
import { nextTick, ref } from 'vue';
import { useDraft, useProblemFlags, useSavedNotice, type TemplateVersion } from '../../src';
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
