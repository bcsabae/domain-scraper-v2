import { computed, inject, onScopeDispose, provide, shallowRef, toValue, type InjectionKey, type MaybeRefOrGetter } from 'vue';

export interface SettingsReport {
  readonly dirty: MaybeRefOrGetter<boolean>;
  readonly saved: MaybeRefOrGetter<boolean>;
  readonly save: () => Promise<boolean>;
  readonly invalid?: MaybeRefOrGetter<boolean>;
  readonly label?: string;
}

interface SettingsScopeHandle {
  readonly add: (report: SettingsReport) => () => void;
}

const SETTINGS_SCOPE: InjectionKey<SettingsScopeHandle> = Symbol('crm-settings-scope');
const PAGE_SAVE: InjectionKey<boolean> = Symbol('crm-page-save');

export function providePageSave(): void {
  provide(PAGE_SAVE, true);
}

export function usePageSave(): boolean {
  return inject(PAGE_SAVE, false);
}

export function useSettingsScope(label?: MaybeRefOrGetter<string | undefined>) {
  const parent = inject(SETTINGS_SCOPE, null);
  const reports = shallowRef<readonly SettingsReport[]>([]);
  provide(SETTINGS_SCOPE, {
    add(report) {
      reports.value = [...reports.value, report];
      const leaveParent = parent?.add({ ...report, label: report.label ?? toValue(label) });
      return () => {
        reports.value = reports.value.filter((entry) => entry !== report);
        leaveParent?.();
      };
    },
  });
  const dirtyReports = computed(() => reports.value.filter((report) => toValue(report.dirty)));
  const dirty = computed(() => dirtyReports.value.length > 0);
  async function save(): Promise<boolean> {
    let allSaved = true;
    for (const report of reports.value) {
      if (toValue(report.dirty) && !(await report.save())) allSaved = false;
    }
    return allSaved;
  }
  return {
    dirty,
    saved: computed(() => reports.value.some((report) => toValue(report.saved))),
    dirtyLabels: computed(() => [...new Set(dirtyReports.value.flatMap((report) => (report.label ? [report.label] : [])))]),
    invalid: computed(() => dirtyReports.value.some((report) => toValue(report.invalid) === true)),
    hasChanges: () => dirty.value,
    save,
    discard: () => undefined,
  };
}

export function useSettingsReport(report: SettingsReport): void {
  const scope = inject(SETTINGS_SCOPE, null);
  if (!scope) return;
  onScopeDispose(scope.add(report));
}

export function useGuardedChoice<T>(current: MaybeRefOrGetter<T>, apply: (next: T) => unknown, guard: (action: () => void) => void) {
  const requested = shallowRef<{ readonly value: T } | null>(null);
  const release = () => {
    requested.value = null;
  };
  const value = computed<T>({
    get: () => (requested.value ? requested.value.value : toValue(current)),
    set: (next) => {
      requested.value = { value: next };
      guard(() => void Promise.resolve(apply(next)).finally(release));
    },
  });
  return { value, release };
}
