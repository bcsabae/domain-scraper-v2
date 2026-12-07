import type { CrmError } from '@crm/core';
import type { NoticeAction, useNotices } from '@crm/vue';

export type Notices = ReturnType<typeof useNotices>;

export function reversal(notices: Notices, label: string, revert: () => Promise<unknown>, doneText: string): NoticeAction {
  return {
    label,
    run: async () => {
      try {
        await revert();
        notices.show({ text: doneText, tone: 'info' });
      } catch (caught) {
        notices.show({ text: (caught as CrmError).userMessage, tone: 'danger' });
      }
    },
  };
}
