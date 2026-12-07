import { CONDITION_OPS, VALUELESS_OPS, type ConditionOp, type Json } from '@crm/core';
import type { ValueType } from './conditionFields';

export type MatchMode = 'all' | 'any';

export interface TestRow {
  field: string;
  op: ConditionOp;
  type: ValueType;
  text: string;
}

export interface BuilderState {
  match: MatchMode;
  tests: TestRow[];
  grouped: boolean;
}

type Parsed = { readonly ok: true; readonly value: Json } | { readonly ok: false; readonly reason: string };

const isObject = (value: Json | undefined): value is { [key: string]: Json | undefined } =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function scalarType(value: Json | undefined): ValueType | null {
  if (typeof value === 'string') return 'text';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  return null;
}

const isCleanText = (text: string) => text !== '' && text.trim() === text;

function rowOf(test: Json | undefined): TestRow | null {
  if (!isObject(test) || typeof test.field !== 'string' || !isCleanText(test.field)) return null;
  if (!(CONDITION_OPS as readonly string[]).includes(String(test.op))) return null;
  if (Object.keys(test).some((key) => !['field', 'op', 'value'].includes(key))) return null;
  const op = test.op as ConditionOp;
  if (VALUELESS_OPS.includes(op)) return 'value' in test ? null : { field: test.field, op, type: 'text', text: '' };
  if (op === 'in') {
    const items = Array.isArray(test.value) ? test.value : null;
    const types = new Set(items?.map(scalarType));
    if (!items || items.length === 0 || types.size !== 1 || types.has(null)) return null;
    if (items.some((item) => typeof item === 'string' && (item.includes(',') || !isCleanText(item)))) return null;
    return { field: test.field, op, type: [...types][0] as ValueType, text: items.map(String).join(', ') };
  }
  const type = scalarType(test.value);
  return type ? { field: test.field, op, type, text: String(test.value) } : null;
}

export function emptyBuilder(): BuilderState {
  return { match: 'all', tests: [], grouped: false };
}

export function toBuilder(condition: Json | undefined): BuilderState | null {
  if (isObject(condition) && Object.keys(condition).length === 0) return emptyBuilder();
  if (!isObject(condition)) return null;
  for (const match of ['all', 'any'] as const) {
    if (match in condition) {
      const list = condition[match];
      if (Object.keys(condition).length !== 1 || !Array.isArray(list) || list.length === 0) return null;
      const tests = list.map(rowOf);
      return tests.every((row): row is TestRow => row !== null) ? { match, tests, grouped: true } : null;
    }
  }
  const single = rowOf(condition);
  return single ? { match: 'all', tests: [single], grouped: false } : null;
}

function parseScalar(text: string, type: ValueType): Parsed {
  const trimmed = text.trim();
  if (type === 'number') {
    const number = Number(trimmed);
    return trimmed !== '' && Number.isFinite(number) ? { ok: true, value: number } : { ok: false, reason: 'Enter a number.' };
  }
  if (type === 'boolean') {
    return trimmed === 'true' || trimmed === 'false' ? { ok: true, value: trimmed === 'true' } : { ok: false, reason: 'Choose yes or no.' };
  }
  return { ok: true, value: text };
}

export function parseTestValue(row: TestRow): Parsed {
  if (VALUELESS_OPS.includes(row.op)) return { ok: true, value: null };
  if (row.op !== 'in') return parseScalar(row.text, row.type);
  const items = row.text.split(',').map((item) => item.trim()).filter((item) => item !== '');
  if (items.length === 0) return { ok: false, reason: 'Enter at least one value, separated by commas.' };
  const parsed = items.map((item) => parseScalar(item, row.type));
  const failed = parsed.find((item) => !item.ok);
  return failed ?? { ok: true, value: parsed.map((item) => (item as { value: Json }).value) };
}

export function testProblem(row: TestRow): string | null {
  if (!row.field.trim()) return 'Choose a field.';
  const parsed = parseTestValue(row);
  return parsed.ok ? null : parsed.reason;
}

function testJson(row: TestRow): Json {
  const parsed = parseTestValue(row);
  const base = { field: row.field.trim(), op: row.op };
  return VALUELESS_OPS.includes(row.op) || !parsed.ok ? base : { ...base, value: parsed.value };
}

export function fromBuilder(state: BuilderState): Json {
  if (state.tests.length === 0) return {};
  if (state.tests.length === 1 && state.match === 'all' && !state.grouped) return testJson(state.tests[0] as TestRow);
  return { [state.match]: state.tests.map(testJson) };
}

export function blankTest(): TestRow {
  return { field: '', op: 'eq', type: 'text', text: '' };
}
