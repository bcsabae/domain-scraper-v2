import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import type { Json, ViewRow } from '@crm/core';
import { useView } from '../useView';
import { asArray, asObject, asText, isWebUrl } from './json';

export const CRAWL_COLUMNS = ['id', 'status', 'error', 'identifier', 'extracts', 'screenshots', 'finished_at', 'created_at'] as const;

export type CrawlRun = Pick<ViewRow<'crawl_runs'>, (typeof CRAWL_COLUMNS)[number]>;

export interface CrawlScreenshot {
  readonly kind: string;
  readonly path: string;
  readonly pageUrl: string | null;
  readonly width: number | null;
  readonly height: number | null;
}

export interface SiteLinkRule {
  readonly label: string;
  readonly pattern: RegExp;
}

export interface SiteLink {
  readonly label: string;
  readonly url: string;
}

export interface SiteLinkType {
  readonly type: string;
  readonly label: string;
  readonly fallback: RegExp;
}

export const SITE_LINK_TYPES: readonly SiteLinkType[] = [
  { type: 'contact', label: 'Contact', fallback: /contact|kontakt/i },
  { type: 'imprint', label: 'Imprint', fallback: /imprint|impressum|legal-notice/i },
  { type: 'terms', label: 'Terms', fallback: /terms|conditions|agb/i },
];

export const DEFAULT_SITE_LINK_RULES: readonly SiteLinkRule[] = SITE_LINK_TYPES.map((t) => ({ label: t.label, pattern: t.fallback }));

function compiled(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, 'i');
  } catch {
    return null;
  }
}

export function profileLinkRules(config: Json | null | undefined, types: readonly SiteLinkType[] = SITE_LINK_TYPES): SiteLinkRule[] {
  const rules = asArray(asObject(asObject(config).page_classification).rules).map((rule) => asObject(rule));
  return types.map((linkType) => {
    const patterns = rules
      .filter((rule) => rule.type === linkType.type)
      .flatMap((rule) => {
        const source = asText(rule.pattern);
        return source && compiled(source) ? [`(?:${source})`] : [];
      });
    return { label: linkType.label, pattern: patterns.length ? new RegExp(patterns.join('|'), 'i') : linkType.fallback };
  });
}

export function useSiteLinkRules() {
  const profiles = useView('scrape_profiles', {
    columns: ['id', 'config'],
    filters: [{ column: 'is_default', op: 'eq', value: true }],
    page: { index: 0, size: 1 },
    count: null,
  });
  return computed<SiteLinkRule[]>(() => profileLinkRules(profiles.rows.value[0]?.config));
}

function useNewestRun(companyId: MaybeRefOrGetter<string | null | undefined>, onlyDone: boolean) {
  const result = useView(
    'crawl_runs',
    () => ({
      columns: CRAWL_COLUMNS,
      filters: [
        { column: 'company_id', op: 'eq', value: toValue(companyId) },
        ...(onlyDone ? [{ column: 'status', op: 'eq', value: 'done' } as const] : []),
      ],
      order: [{ column: 'created_at', ascending: false }],
      page: { index: 0, size: 1 },
      count: null,
    }),
    { enabled: () => !!toValue(companyId) },
  );
  return { ...result, run: computed<CrawlRun | null>(() => result.rows.value[0] ?? null) };
}

export function useLatestCrawl(companyId: MaybeRefOrGetter<string | null | undefined>) {
  const done = useNewestRun(companyId, true);
  const newest = useNewestRun(companyId, false);
  return {
    run: done.run,
    latest: newest.run,
    newerAttempt: computed<CrawlRun | null>(() => {
      const latest = newest.run.value;
      return latest && latest.status !== 'done' && latest.id !== done.run.value?.id ? latest : null;
    }),
    isLoading: computed(() => done.isLoading.value || newest.isLoading.value),
    error: computed(() => done.error.value ?? newest.error.value),
    refetch: () => Promise.all([done.refetch(), newest.refetch()]),
  };
}

function numberOrNull(value: Json | undefined): number | null {
  return typeof value === 'number' ? value : null;
}

export function crawlScreenshots(run: Pick<CrawlRun, 'screenshots'> | null): CrawlScreenshot[] {
  if (!run) return [];
  return asArray(run.screenshots).flatMap((entry) => {
    const shot = asObject(entry);
    const path = asText(shot.path);
    if (!path) return [];
    return [
      {
        kind: asText(shot.kind) ?? 'page',
        path,
        pageUrl: isWebUrl(shot.url) ? shot.url : null,
        width: numberOrNull(shot.w),
        height: numberOrNull(shot.h),
      },
    ];
  });
}

export function crawlPageUrls(run: Pick<CrawlRun, 'screenshots' | 'extracts'> | null): string[] {
  if (!run) return [];
  const fromShots = crawlScreenshots(run).flatMap((s) => (s.pageUrl ? [s.pageUrl] : []));
  const fromExtracts = Object.values(asObject(run.extracts)).flatMap((value) =>
    asArray(value).flatMap((entry) => {
      const url = asObject(entry).page_url;
      return isWebUrl(url) ? [url] : [];
    }),
  );
  return [...new Set([...fromShots, ...fromExtracts])];
}

function pathOf(url: string): string {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
}

export function siteLinks(run: Pick<CrawlRun, 'screenshots' | 'extracts'> | null, rules: readonly SiteLinkRule[]): SiteLink[] {
  const urls = crawlPageUrls(run);
  return rules.flatMap((rule) => {
    const url = urls.find((candidate) => rule.pattern.test(pathOf(candidate)));
    return url ? [{ label: rule.label, url }] : [];
  });
}

export function siteHome(identifier: string | null | undefined): string | null {
  if (!identifier) return null;
  const url = /^https?:\/\//i.test(identifier) ? identifier : `https://${identifier}`;
  return isWebUrl(url) ? url : null;
}
