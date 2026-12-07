import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Ajv from 'ajv';
import { describe, expect, it } from 'vitest';
import { configKeyGroups, SCRAPE_PROFILE_CODE_DEFAULTS, scrapeProfileConfigSchema, workspaceSettingsSchema } from '../src';
import { latestFunctionBody } from './migrations';

describe('workspace settings schema', () => {
  it('is the schema the server checks with', () => {
    const sql = latestFunctionBody('private.workspace_settings_schema');
    const json = /'([\s\S]*)'::json/.exec(sql)?.[1];
    expect(JSON.parse(json ?? 'null')).toEqual(workspaceSettingsSchema);
  });
});

describe('scrape profile code defaults', () => {
  const workerConfig = readFileSync(resolve(process.cwd(), '../worker/crawl_engine/config.py'), 'utf8');
  const python = (value: unknown) => (typeof value === 'boolean' ? (value ? 'True' : 'False') : typeof value === 'string' ? `"${value}"` : String(value));

  it('pass the schema the editor checks with', () => {
    const validate = new Ajv({ strictTypes: false }).compile(scrapeProfileConfigSchema);
    expect(validate(SCRAPE_PROFILE_CODE_DEFAULTS)).toBe(true);
  });

  it('match the scalar defaults of the worker', () => {
    const crawl = SCRAPE_PROFILE_CODE_DEFAULTS.crawl as Record<string, unknown>;
    for (const [key, value] of Object.entries(crawl).filter(([, v]) => !Array.isArray(v))) {
      const line = new RegExp(`^\\s+${key}: [^\\n]*?(= |Field\\()${python(value).replace(/[.()/]/g, '\\$&')}[,)\\n]`, 'm');
      expect(workerConfig, key).toMatch(line);
    }
  });

  it('match the list defaults of the worker', () => {
    const lists = Object.values(SCRAPE_PROFILE_CODE_DEFAULTS).flatMap((section) => Object.values(section as Record<string, unknown>).filter(Array.isArray));
    for (const item of lists.flat().filter((v): v is string | number => typeof v !== 'object')) {
      expect(workerConfig).toContain(typeof item === 'string' ? `"${item}"` : String(item));
    }
  });

  it('cover every section and key of the schema', () => {
    const groups = configKeyGroups(scrapeProfileConfigSchema);
    expect(groups.map((g) => g.section)).toEqual(Object.keys(SCRAPE_PROFILE_CODE_DEFAULTS));
    expect(groups.find((g) => g.section === 'contacts')?.keys).toEqual(['excluded_domains', 'generic_prefixes']);
  });
});
