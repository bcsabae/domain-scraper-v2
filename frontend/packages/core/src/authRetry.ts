import type { CrmClient } from './client';
import { CrmError, toCrmError } from './errors';

const EXPIRED_TOKEN_CODES: ReadonlySet<string> = new Set(['PGRST301', 'PGRST303']);

const settled = new WeakSet<CrmError>();

function final(error: CrmError): CrmError {
  settled.add(error);
  return error;
}

function needsRefresh(error: CrmError): boolean {
  return EXPIRED_TOKEN_CODES.has(error.code) && !settled.has(error);
}

export async function withAuthRetry<T>(client: CrmClient, run: (workspaceId: string | null) => Promise<T>): Promise<T> {
  const workspaceId = client.workspaceId();
  try {
    return await run(workspaceId);
  } catch (error) {
    const crmError = toCrmError(error);
    if (!needsRefresh(crmError)) throw crmError;
    const { error: refreshError } = await client.supabase.auth.refreshSession();
    if (refreshError) {
      const refreshFailure = toCrmError(refreshError);
      throw final(refreshFailure.kind === 'network' ? refreshFailure : crmError);
    }
    if (client.workspaceId() !== workspaceId) throw new CrmError('invalid', 'client', 'workspace_changed');
    try {
      return await run(workspaceId);
    } catch (retryError) {
      throw final(toCrmError(retryError));
    }
  }
}
