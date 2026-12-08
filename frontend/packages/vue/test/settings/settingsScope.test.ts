import { describe, expect, it } from 'vitest';
import { createApp, defineComponent, h, nextTick, ref, type Ref } from 'vue';
import { providePageSave, useGuardedChoice, usePageSave, useSettingsReport, useSettingsScope } from '../../src';

interface Probe {
  readonly dirty: Ref<boolean>;
  readonly saved: Ref<boolean>;
  readonly name: string;
  readonly result: Ref<boolean>;
}

function probe(name: string): Probe {
  return { name, dirty: ref(false), saved: ref(false), result: ref(true) };
}

function mountScopes(reports: readonly Probe[], show: Ref<boolean>) {
  let root!: ReturnType<typeof useSettingsScope>;
  let section!: ReturnType<typeof useSettingsScope>;
  const saved: string[] = [];
  const Reporter = defineComponent({
    props: { index: { type: Number, required: true } },
    setup(props) {
      const report = reports[props.index] as Probe;
      useSettingsReport({
        dirty: report.dirty,
        saved: report.saved,
        save: async () => {
          saved.push(report.name);
          return report.result.value;
        },
      });
      return () => null;
    },
  });
  const Section = defineComponent(() => {
    section = useSettingsScope();
    return () => (show.value ? reports.map((_, index) => h(Reporter, { index })) : null);
  });
  const Root = defineComponent(() => {
    root = useSettingsScope();
    return () => h(Section);
  });
  const app = createApp(Root);
  app.mount(document.createElement('div'));
  return { root: () => root, section: () => section, saved, app };
}

describe('settings scope', () => {
  it('passes dirty and saved state up to every enclosing scope', async () => {
    const first = probe('first');
    const second = probe('second');
    const { root, section } = mountScopes([first, second], ref(true));
    expect(root().dirty.value).toBe(false);
    second.dirty.value = true;
    expect(section().dirty.value).toBe(true);
    expect(root().hasChanges()).toBe(true);
    first.saved.value = true;
    expect(section().saved.value).toBe(true);
  });

  it('saves every dirty editor in order and reports a failure after trying the rest', async () => {
    const first = probe('first');
    const second = probe('second');
    const third = probe('third');
    first.dirty.value = true;
    second.dirty.value = true;
    third.dirty.value = true;
    second.result.value = false;
    const { root, saved } = mountScopes([first, second, third], ref(true));
    expect(await root().save()).toBe(false);
    expect(saved).toEqual(['first', 'second', 'third']);
  });

  it('tells parts inside a page-save scope to hide their own save buttons', () => {
    let inside: boolean | null = null;
    let outside: boolean | null = null;
    const Child = defineComponent({ setup: () => ((inside = usePageSave()), () => null) });
    const Page = defineComponent({ setup: () => (providePageSave(), () => h(Child)) });
    const Plain = defineComponent({ setup: () => ((outside = usePageSave()), () => null) });
    createApp({ render: () => [h(Page), h(Plain)] }).mount(document.createElement('div'));
    expect(inside).toBe(true);
    expect(outside).toBe(false);
  });

  it('forgets editors that are no longer shown', async () => {
    const only = probe('only');
    only.dirty.value = true;
    const show = ref(true);
    const { root } = mountScopes([only], show);
    expect(root().dirty.value).toBe(true);
    show.value = false;
    await nextTick();
    expect(root().dirty.value).toBe(false);
  });
});

describe('guarded choice', () => {
  it('shows the requested value while the guard waits and falls back on release', async () => {
    const current = ref('a');
    const choice = useGuardedChoice(current, (next: string) => (current.value = next), () => undefined);
    choice.value.value = 'b';
    expect(choice.value.value).toBe('b');
    expect(current.value).toBe('a');
    choice.release();
    expect(choice.value.value).toBe('a');
  });

  it('applies the value when the guard lets it through', async () => {
    const current = ref('a');
    const choice = useGuardedChoice(current, (next: string) => (current.value = next), (action) => action());
    choice.value.value = 'b';
    await Promise.resolve();
    await Promise.resolve();
    expect(current.value).toBe('b');
    expect(choice.value.value).toBe('b');
  });
});

describe('settings scope labels and validity', () => {
  it('names the dirty sections and says when one of them is invalid', async () => {
    const dirty = ref(false);
    const invalid = ref(false);
    let root!: ReturnType<typeof useSettingsScope>;
    const Reporter = defineComponent(() => {
      useSettingsReport({ dirty, saved: ref(false), save: async () => true, invalid });
      return () => null;
    });
    const Section = defineComponent({
      props: { title: { type: String, required: true } },
      setup(props) {
        useSettingsScope(() => props.title);
        return () => h(Reporter);
      },
    });
    const Root = defineComponent(() => {
      root = useSettingsScope();
      return () => [h(Section, { title: 'Stages' })];
    });
    createApp(Root).mount(document.createElement('div'));
    expect(root.dirtyLabels.value).toEqual([]);
    dirty.value = true;
    await nextTick();
    expect(root.dirtyLabels.value).toEqual(['Stages']);
    expect(root.invalid.value).toBe(false);
    invalid.value = true;
    await nextTick();
    expect(root.invalid.value).toBe(true);
  });
});
