import type { CrmClient } from './client';
import { toCrmError } from './errors';

const EXPIRED_TOKEN_CODES: ReadonlySet<string> = new Set(['PGRST301', 'PGRST303']);

export async function withAuthRetry<T>(client: CrmClient, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const crmError = toCrmError(error);
    if (!EXPIRED_TOKEN_CODES.has(crmError.code)) throw crmError;
    const { error: refreshError } = await client.supabase.auth.refreshSession();
    if (refreshError) {
      const refreshFailure = toCrmError(refreshError);
      throw refreshFailure.kind === 'network' ? refreshFailure : crmError;
    }
    return run();
  }
}
