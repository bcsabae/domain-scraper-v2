import type { Json } from '../api';
import type { JsonSchema } from './jsonSchema';

const texts: JsonSchema = { type: 'array', items: { type: 'string' } };

export const scrapeProfileConfigSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    crawl: {
      type: 'object',
      additionalProperties: false,
      properties: {
        max_depth: { type: 'integer', minimum: 0 },
        max_pages: { type: 'integer', minimum: 1 },
        request_timeout: { type: 'number', exclusiveMinimum: 0 },
        run_deadline_seconds: { type: 'integer', minimum: 1 },
        user_agent: { type: 'string' },
        follow_subdomains: { type: 'boolean' },
        strip_query_strings: { type: 'boolean' },
        fetch_strategy: { enum: ['auto', 'httpx', 'playwright'] },
        playwright_browser: { enum: ['chromium'] },
        stealth_mode: { type: 'boolean' },
        page_load_wait: { enum: ['commit', 'domcontentloaded', 'load', 'networkidle'] },
        request_delay_ms: { type: 'array', items: { type: 'integer', minimum: 0 }, minItems: 2, maxItems: 2 },
        max_visits_per_path: { type: 'integer', minimum: 1 },
        preferred_budget: { type: 'integer', minimum: 0 },
        load_iframes: { type: 'boolean' },
        exclude_patterns: texts,
        preferred_paths: texts,
        skip_extensions: texts,
        screenshots: { type: 'array', items: { type: 'string', pattern: '^[A-Za-z0-9_-]+$' } },
      },
    },
    contacts: {
      type: 'object',
      additionalProperties: false,
      properties: { excluded_domains: texts, generic_prefixes: texts },
    },
    page_classification: {
      type: 'object',
      additionalProperties: false,
      properties: {
        rules: {
          type: 'array',
          items: {
            type: 'object',
            required: ['pattern', 'type'],
            additionalProperties: false,
            properties: { pattern: { type: 'string' }, type: { type: 'string' } },
          },
        },
        title_keywords: { type: 'object', additionalProperties: texts },
        default_type: { type: 'string' },
        home_paths: texts,
      },
    },
    checks: { type: 'object', additionalProperties: { type: 'boolean' } },
    facts: { type: 'object', additionalProperties: { type: 'string', minLength: 1 } },
  },
};

export const SCRAPE_PROFILE_SECRET_NAMES = ['proxy_url'] as const;

export const scrapeProfileSecretRefsSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: { proxy_url: { type: 'string', pattern: '^[0-9a-f-]{36}:profile:[a-z0-9][a-z0-9_-]*$' } },
};

export const SCRAPE_PROFILE_CODE_DEFAULTS: { readonly [section: string]: Json } = {
  crawl: {
    max_depth: 3,
    max_pages: 100,
    request_timeout: 5,
    user_agent: 'Mozilla/5.0 (compatible; IntelBot/1.0)',
    follow_subdomains: false,
    strip_query_strings: false,
    fetch_strategy: 'auto',
    playwright_browser: 'chromium',
    stealth_mode: true,
    page_load_wait: 'networkidle',
    request_delay_ms: [500, 1500],
    exclude_patterns: [],
    preferred_paths: [],
    preferred_budget: 0,
    load_iframes: true,
    skip_extensions: ['.pdf', '.jpg', '.jpeg', '.png', '.gif', '.svg', '.zip', '.xls', '.xlsx', '.doc', '.docx'],
    screenshots: ['home'],
  },
  contacts: {
    generic_prefixes: ['info', 'hello', 'contact', 'support', 'sales', 'admin', 'office'],
    excluded_domains: [],
  },
  page_classification: {
    rules: [
      { pattern: '/(imprint|impressum)', type: 'imprint' },
      { pattern: '/(about|about-us)', type: 'about' },
      { pattern: '/(team|our-team)', type: 'team' },
      { pattern: '/(privacy)', type: 'privacy' },
      { pattern: '/(contact)', type: 'contact' },
      { pattern: '/(terms)', type: 'terms' },
    ],
    title_keywords: { imprint: ['imprint', 'impressum'], about: ['about us'], team: ['team'] },
    default_type: 'other',
    home_paths: ['/', ''],
  },
  checks: {},
  facts: {},
};

export interface ConfigKeyGroup {
  readonly section: string;
  readonly keys: readonly string[];
}

export function configKeyGroups(schema: JsonSchema): ConfigKeyGroup[] {
  const sections = (schema.properties ?? {}) as Record<string, JsonSchema>;
  return Object.entries(sections).map(([section, sub]) => ({ section, keys: Object.keys((sub.properties ?? {}) as Record<string, unknown>) }));
}
