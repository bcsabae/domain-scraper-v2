import { describe, expect, it } from 'vitest';
import { conditionSchema, optionalConditionSchema, scrapeProfileConfigSchema, signalValueSchema, workspaceSettingsSchema } from '@crm/core';
import { checkJson } from '../../src/settings/json/jsonCheck';

const messages = (text: string, schema = scrapeProfileConfigSchema) => checkJson(text, schema).problems.map((p) => p.message);

describe('checkJson', () => {
  it('accepts a valid scrape profile config and returns its value', () => {
    const result = checkJson('{"crawl": {"max_pages": 50, "fetch_strategy": "httpx"}}', scrapeProfileConfigSchema);
    expect(result.problems).toEqual([]);
    expect(result.value).toEqual({ crawl: { max_pages: 50, fetch_strategy: 'httpx' } });
  });

  it('names unknown keys and points at them', () => {
    const text = '{\n  "crawl": {\n    "max_page": 5\n  }\n}';
    const [problem] = checkJson(text, scrapeProfileConfigSchema).problems;
    expect(problem).toMatchObject({ message: 'crawl: Unknown key "max_page".', line: 3 });
    expect(text.slice(problem?.from, problem?.to)).toBe('"max_page"');
  });

  it('describes wrong types, values and ranges at their path', () => {
    expect(messages('{"crawl": {"max_pages": "many", "fetch_strategy": "curl", "max_depth": -1}}')).toEqual([
      'crawl.max_pages: Must be a whole number.',
      'crawl.fetch_strategy: Use one of: "auto", "httpx", "playwright".',
      'crawl.max_depth: Must be at least 0.',
    ]);
    expect(messages('{"crawl": {"request_delay_ms": [1]}}')).toEqual(['crawl.request_delay_ms: Must have at least 2 items.']);
    expect(messages('{"crawl": {"screenshots": ["home.page"]}}')).toEqual(['crawl.screenshots.0: Has the wrong format.']);
  });

  it('reports broken JSON with its position and no value', () => {
    const result = checkJson('{"crawl": {"max_pages": 5,, }}', scrapeProfileConfigSchema);
    expect(result.value).toBeUndefined();
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]?.message).toBe("Expected a property name in double quotes at line 1, column 27.");
    expect(result.problems[0]?.from).toBe(26);
    expect(messages('')).toEqual(['Enter a JSON value.']);
    expect(messages('{"crawl": ')).toEqual(['Expected a value at line 1, column 11.']);
  });

  it('says what the JSON parser expected, with line and column', () => {
    expect(messages('{\n  "crawl": {\n    max_pages: 5\n  }\n}')).toEqual(["Expected a property name or '}' at line 3, column 5."]);
    expect(messages('{"crawl" {}}')).toEqual(["Expected ':' after the property name at line 1, column 10."]);
    expect(messages('{"crawl": {} "x": 1}')).toEqual(["Expected ',' or '}' at line 1, column 14."]);
    expect(messages('{"checks": [1 2]}')).toEqual(["Expected ',' or ']' at line 1, column 15."]);
    expect(messages('{"checks": [,]}')).toEqual(["Expected a value or ']' at line 1, column 13."]);
    expect(messages('{"facts": {"a": "b\\q"}}')).toEqual(['Expected a valid escape such as \\n or \\" at line 1, column 19.']);
    expect(messages('{"facts": {"a": "b}}')).toEqual(['Expected a closing \'"\' at line 1, column 21.']);
    expect(messages('{} x')).toEqual(['Expected the end of the JSON at line 1, column 4.']);
    expect(messages('{"crawl": {"stealth_mode": tru}}')).toEqual(['Expected a value at line 1, column 28.']);
  });

  it('shows the location once in the display text', () => {
    const [syntax] = checkJson('{"a" 1}', scrapeProfileConfigSchema).problems;
    expect(syntax?.text).toBe("Expected ':' after the property name at line 1, column 6.");
    const [schema] = checkJson('{"crawl": {"max_depth": -1}}', scrapeProfileConfigSchema).problems;
    expect(schema?.text).toBe('Line 1: crawl.max_depth: Must be at least 0.');
  });

  it('checks conditions, nested groups included', () => {
    const valid = '{"all": [{"field": "crawl_status", "op": "eq", "value": "done"}, {"any": [{"field": "a", "op": "exists"}]}]}';
    expect(messages(valid, conditionSchema)).toEqual([]);
    expect(messages('{}', conditionSchema)).toEqual([]);
    expect(messages('{"all": [{"field": "a", "op": "like", "value": 1}]}', conditionSchema)).toEqual([
      'all.0.op: Use one of: "eq", "neq", "in", "contains", "gt", "gte", "lt", "lte", "exists", "missing".',
    ]);
    expect(messages('{"field": "a", "op": "in", "value": "x"}', conditionSchema)).toEqual(['value: Must be a list.']);
    expect(messages('{"any": {"field": "a"}}', conditionSchema)).toEqual(['any: Must be a list.']);
    expect(messages('{"field": "a"}', conditionSchema)).toEqual(['Missing key "op".']);
    expect(messages('null', optionalConditionSchema)).toEqual([]);
    expect(messages('null', conditionSchema)).toEqual(['Must be an object.']);
  });

  it('checks a signal value against its kind', () => {
    expect(messages('"cart"', signalValueSchema('contains'))).toEqual([]);
    expect(messages('""', signalValueSchema('pattern'))).toEqual(['Must not be empty.']);
    expect(messages('"cart"', signalValueSchema('contains_any'))).toEqual(['Must be a list.']);
    expect(messages('[]', signalValueSchema('contains_any'))).toEqual(['Must have at least 1 item.']);
  });

  it('checks workspace settings', () => {
    expect(messages('{"recrawl_after_days": null, "ingest_per_minute": 30}', workspaceSettingsSchema)).toEqual([]);
    expect(messages('{"recrawl_after_days": 0, "colour": "red"}', workspaceSettingsSchema)).toEqual([
      'recrawl_after_days: Must be at least 1.',
      'Unknown key "colour".',
    ]);
  });
});
