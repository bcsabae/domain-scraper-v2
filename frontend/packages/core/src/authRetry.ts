import type { CrmClient } from './client';
import { CrmError, toCrmError } from './errors';

const EXPIRED_TOKEN_CODES: ReadonlySet<string> = new Set(['PGRST301', 'PGRST303']);

export async function withAuthRetry<T>(client: CrmClient, run: (workspaceId: string | null) => Promise<T>): Promise<T> {
  const workspaceId = client.workspaceId();
  try {
    return await run(workspaceId);
  } catch (error) {
    const crmError = toCrmError(error);
    if (!EXPIRED_TOKEN_CODES.has(crmError.code)) throw crmError;
    const { error: refreshError } = await client.supabase.auth.refreshSession();
    if (refreshError) {
      const refreshFailure = toCrmError(refreshError);
      throw refreshFailure.kind === 'network' ? refreshFailure : crmError;
    }
    if (client.workspaceId() !== workspaceId) throw new CrmError('invalid', 'client', 'workspace_changed');
    return run(workspaceId);
  }
}
