import type { MaybeRefOrGetter } from 'vue';
import type { RpcArgs, RpcName, RpcResult } from '@crm/core';
import { useAction } from '../useAction';
import { useProblemFlags, useSavedNotice } from './useFormChecks';
import { useRecordDraft } from './useRecordDraft';

export type SaveRpc = { [R in RpcName]: RpcResult<R> extends string ? R : never }[RpcName];

export interface RecordEditorOptions<R extends { readonly id: string }, D, A extends SaveRpc> {
  readonly rows: MaybeRefOrGetter<readonly R[]>;
  readonly toDraft: (row: R | null) => D;
  readonly action: A;
  readonly toArgs: (draft: D, id: string | null) => RpcArgs<A>;
}

export function useRecordEditor<R extends { readonly id: string }, D, A extends SaveRpc>(options: RecordEditorOptions<R, D, A>) {
  const record = useRecordDraft(options.rows, options.toDraft);
  const notice = useSavedNotice(record.dirty);
  const checks = useProblemFlags();
  const save = useAction(options.action, {
    onSuccess: (id) => {
      record.selectedId.value = id as string;
      notice.markSaved();
    },
  });
  return {
    ...record,
    saved: notice.saved,
    checks,
    save,
    submit: () => save.trigger(options.toArgs(record.draft.value, record.selectedId.value)),
  };
}
