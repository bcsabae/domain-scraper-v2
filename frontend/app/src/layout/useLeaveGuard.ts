import { ref } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter, type RouteLocationNormalized } from 'vue-router';
import { useUnsavedGuard, type useSettingsScope } from '@crm/vue';

export type SettingsScope = ReturnType<typeof useSettingsScope>;

export function useLeaveGuard(settings: SettingsScope) {
  const router = useRouter();
  const unsaved = useUnsavedGuard(settings);
  const saving = ref(false);
  const failed = ref(false);
  let allowOnce = false;

  const ask = (to: RouteLocationNormalized) => {
    if (allowOnce) {
      allowOnce = false;
      return true;
    }
    if (!settings.dirty.value) return true;
    unsaved.guard(() => {
      allowOnce = true;
      void router.push(to.fullPath);
    });
    return false;
  };
  onBeforeRouteLeave(ask);
  onBeforeRouteUpdate(ask);

  async function saveAll(): Promise<void> {
    saving.value = true;
    try {
      failed.value = !(await settings.save());
    } finally {
      saving.value = false;
    }
  }

  return {
    settings,
    dialog: unsaved,
    saving,
    failed,
    saveAll,
    allowNextLeave: () => {
      allowOnce = true;
    },
  };
}

export type LeaveGuard = ReturnType<typeof useLeaveGuard>;
