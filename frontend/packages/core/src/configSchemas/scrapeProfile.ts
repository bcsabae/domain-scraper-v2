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
