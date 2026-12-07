import { useQuery } from '@tanstack/vue-query';
import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { toCrmError, type CrmClient, type CrmError } from '@crm/core';
import { viewQueryKey } from '../keys';
import { useCrm } from '../plugin';
import { isWebUrl } from './json';

export const CRAWL_BUCKET = 'crawls';
export const SIGNED_URL_SECONDS = 3600;

export async function signCrawlFiles(client: CrmClient, paths: readonly string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const { data, error } = await client.supabase.storage.from(CRAWL_BUCKET).createSignedUrls([...paths], SIGNED_URL_SECONDS);
  if (error) throw toCrmError(error);
  return Object.fromEntries(
    (data ?? []).flatMap((entry) => (entry.path && !entry.error && isWebUrl(entry.signedUrl) ? [[entry.path, entry.signedUrl]] : [])),
  );
}

export function useSignedScreenshots(paths: MaybeRefOrGetter<readonly string[]>) {
  const crm = useCrm();
  const store = crm.useSessionStore();
  const scope = computed(() => store.scope);
  const query = useQuery({
    queryKey: computed(() => viewQueryKey(scope.value, 'crawl_runs', { signed: [...toValue(paths)] })),
    queryFn: () => signCrawlFiles(crm.client, toValue(paths)),
    enabled: computed(() => scope.value !== null && toValue(paths).length > 0),
    staleTime: (SIGNED_URL_SECONDS - 300) * 1000,
  });
  return {
    urls: computed<Record<string, string>>(() => (scope.value === null ? {} : (query.data.value ?? {}))),
    isLoading: query.isLoading,
    error: computed<CrmError | null>(() => (query.error.value ? toCrmError(query.error.value) : null)),
    refetch: query.refetch,
  };
}
