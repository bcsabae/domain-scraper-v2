import { defineStore } from 'pinia';
import { ref } from 'vue';
import { useCrm } from './plugin';

export type NoticeTone = 'success' | 'info' | 'warning' | 'danger';

export interface NoticeAction {
  readonly label: string;
  readonly run: () => unknown;
}

export interface NoticeInput {
  readonly text: string;
  readonly tone?: NoticeTone;
  readonly action?: NoticeAction;
  readonly timeoutMs?: number;
}

export interface Notice extends NoticeInput {
  readonly id: number;
  readonly tone: NoticeTone;
}

const DEFAULT_TIMEOUT_MS = 6000;

const useNoticeStore = defineStore('crm-notices', () => {
  const notices = ref<Notice[]>([]);
  let nextId = 0;
  const timers = new Map<number, ReturnType<typeof setTimeout>>();

  function dismiss(id: number) {
    clearTimeout(timers.get(id));
    timers.delete(id);
    notices.value = notices.value.filter((notice) => notice.id !== id);
  }

  function show(input: NoticeInput): number {
    const id = ++nextId;
    notices.value = [...notices.value, { ...input, id, tone: input.tone ?? 'success' }];
    const timeout = input.timeoutMs ?? (input.action ? DEFAULT_TIMEOUT_MS * 2 : DEFAULT_TIMEOUT_MS);
    if (timeout > 0) timers.set(id, setTimeout(() => dismiss(id), timeout));
    return id;
  }

  async function act(id: number) {
    const notice = notices.value.find((n) => n.id === id);
    dismiss(id);
    await notice?.action?.run();
  }

  return { notices, show, dismiss, act };
});

export function useNotices() {
  return useNoticeStore(useCrm().pinia);
}
