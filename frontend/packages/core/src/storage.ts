import type { CrmClient } from './client';
import { withAuthRetry } from './authRetry';
import { CrmError, toCrmError } from './errors';
import { isWebUrl } from './json';

export const CRAWL_BUCKET = 'crawls';
export const SIGNED_URL_SECONDS = 3600;

export type SignedUrls = Readonly<Record<string, string>>;

const EXPIRED_TOKEN = /jwt expired|exp.*claim/i;

function storageError(error: { readonly message?: string }): CrmError {
  return EXPIRED_TOKEN.test(error.message ?? '') ? new CrmError('auth', 'PGRST303', 'session_expired', '', error.message) : toCrmError(error);
}

export function signCrawlFiles(client: CrmClient, paths: readonly string[]): Promise<SignedUrls> {
  if (paths.length === 0) return Promise.resolve({});
  return withAuthRetry(client, async () => {
    const { data, error } = await client.supabase.storage.from(CRAWL_BUCKET).createSignedUrls([...paths], SIGNED_URL_SECONDS);
    if (error) throw storageError(error);
    return Object.fromEntries(
      (data ?? []).flatMap((entry) => (entry.path && !entry.error && isWebUrl(entry.signedUrl) ? [[entry.path, entry.signedUrl]] : [])),
    );
  });
}
