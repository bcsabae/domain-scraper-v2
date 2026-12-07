import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { signCrawlFiles, SIGNED_URL_SECONDS, type SignedUrls } from '@crm/core';
import { useCrmQuery } from '../useCrmQuery';

const RENEW_BEFORE_SECONDS = 300;

export function useSignedScreenshots(paths: MaybeRefOrGetter<readonly string[]>) {
  const query = useCrmQuery({
    key: () => ['signed-crawl-files', [...toValue(paths)]],
    fn: ({ client }) => signCrawlFiles(client, toValue(paths)),
    invalidatedBy: ['crawl_runs'],
    enabled: () => toValue(paths).length > 0,
    staleTime: (SIGNED_URL_SECONDS - RENEW_BEFORE_SECONDS) * 1000,
  });
  return {
    urls: computed<SignedUrls>(() => query.data.value ?? {}),
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
