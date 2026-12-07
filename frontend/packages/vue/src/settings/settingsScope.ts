import { computed, inject, onScopeDispose, provide, shallowRef, toValue, type InjectionKey, type MaybeRefOrGetter } from 'vue';

export interface SettingsReport {
  readonly dirty: MaybeRefOrGetter<boolean>;
  readonly saved: MaybeRefOrGetter<boolean>;
  readonly save: () => Promise<boolean>;
}

interface SettingsScopeHandle {
  readonly add: (report: SettingsReport) => () => void;
}

const SETTINGS_SCOPE: InjectionKey<SettingsScopeHandle> = Symbol('crm-settings-scope');

export function useSettingsScope() {
  const parent = inject(SETTINGS_SCOPE, null);
  const reports = shallowRef<readonly SettingsReport[]>([]);
  provide(SETTINGS_SCOPE, {
    add(report) {
      reports.value = [...reports.value, report];
      const leaveParent = parent?.add(report);
      return () => {
        reports.value = reports.value.filter((entry) => entry !== report);
        leaveParent?.();
      };
    },
  });
  const dirty = computed(() => reports.value.some((report) => toValue(report.dirty)));
  async function save(): Promise<boolean> {
    for (const report of reports.value) {
      if (toValue(report.dirty) && !(await report.save())) return false;
    }
    return true;
  }
  return {
    dirty,
    saved: computed(() => reports.value.some((report) => toValue(report.saved))),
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
