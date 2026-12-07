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

export const DEFAULT_SITE_LINK_RULES: readonly SiteLinkRule[] = [
  { label: 'Contact', pattern: /contact|kontakt/i },
  { label: 'Imprint', pattern: /imprint|impressum|legal-notice/i },
  { label: 'Terms', pattern: /terms|conditions|agb/i },
];

export function useLatestCrawl(companyId: MaybeRefOrGetter<string | null | undefined>) {
  const result = useView(
    'crawl_runs',
    () => ({
      columns: CRAWL_COLUMNS,
      filters: [{ column: 'company_id', op: 'eq', value: toValue(companyId) }],
      order: [{ column: 'created_at', ascending: false }],
      page: { index: 0, size: 1 },
      count: null,
    }),
    { enabled: () => !!toValue(companyId) },
  );
  return { ...result, run: computed<CrawlRun | null>(() => result.rows.value[0] ?? null) };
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
