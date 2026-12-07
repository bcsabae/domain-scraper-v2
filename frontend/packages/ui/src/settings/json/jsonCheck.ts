import Ajv, { type ErrorObject, type ValidateFunction } from 'ajv';
import type { Json, JsonSchema } from '@crm/core';
import { findProperty, firstSyntaxError, nodeAtPath, parseJsonTree } from './jsonLocation';

export interface JsonProblem {
  readonly from: number;
  readonly to: number;
  readonly line: number;
  readonly message: string;
}

export interface JsonCheck {
  readonly value: Json | undefined;
  readonly problems: readonly JsonProblem[];
}

const ajv = new Ajv({ allErrors: true, strictTypes: false });
const validators = new WeakMap<JsonSchema, ValidateFunction>();

function validatorFor(schema: JsonSchema): ValidateFunction {
  let validate = validators.get(schema);
  if (!validate) {
    validate = ajv.compile(schema);
    validators.set(schema, validate);
  }
  return validate;
}

const TYPE_NAMES: Readonly<Record<string, string>> = {
  integer: 'a whole number',
  number: 'a number',
  string: 'a text',
  boolean: 'true or false',
  array: 'a list',
  object: 'an object',
  null: 'null',
};

function typeNames(type: unknown): string {
  return (Array.isArray(type) ? type : [type]).map((t) => TYPE_NAMES[String(t)] ?? String(t)).join(' or ');
}

function describe(error: ErrorObject): string {
  const params = error.params as Record<string, unknown>;
  switch (error.keyword) {
    case 'additionalProperties':
      return `Unknown key "${String(params.additionalProperty)}".`;
    case 'required':
      return `Missing key "${String(params.missingProperty)}".`;
    case 'enum':
      return `Use one of: ${(params.allowedValues as unknown[]).map((v) => JSON.stringify(v)).join(', ')}.`;
    case 'type':
      return `Must be ${typeNames(params.type)}.`;
    case 'minimum':
      return `Must be at least ${String(params.limit)}.`;
    case 'maximum':
      return `Must be at most ${String(params.limit)}.`;
    case 'exclusiveMinimum':
      return `Must be more than ${String(params.limit)}.`;
    case 'minLength':
      return params.limit === 1 ? 'Must not be empty.' : `Must have at least ${String(params.limit)} characters.`;
    case 'minItems':
      return `Must have at least ${String(params.limit)} item${params.limit === 1 ? '' : 's'}.`;
    case 'maxItems':
      return `Must have at most ${String(params.limit)} item${params.limit === 1 ? '' : 's'}.`;
    case 'pattern':
      return 'Has the wrong format.';
    case 'uniqueItems':
      return 'Lists the same item twice.';
    default:
      return `${(error.message ?? 'Is not valid').replace(/^./, (c) => c.toUpperCase())}.`;
  }
}

function pathOf(error: ErrorObject): string[] {
  return error.instancePath
    .split('/')
    .slice(1)
    .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'));
}

function lineAt(text: string, position: number): number {
  return text.slice(0, position).split('\n').length;
}

function problem(text: string, from: number, to: number, message: string): JsonProblem {
  return { from, to: Math.max(to, from), line: lineAt(text, from), message };
}

function schemaProblems(text: string, errors: readonly ErrorObject[]): JsonProblem[] {
  const tree = parseJsonTree(text);
  const seen = new Set<string>();
  return errors
    .filter((error) => error.keyword !== 'if')
    .flatMap((error) => {
      const path = pathOf(error);
      const node = nodeAtPath(tree, path, text);
      const property = error.keyword === 'additionalProperties' && node ? findProperty(node, String(error.params.additionalProperty), text) : null;
      const target = property?.getChild('PropertyName') ?? node;
      const from = target?.from ?? 0;
      const to = error.keyword === 'required' ? from + 1 : (target?.to ?? text.length);
      const label = path.length ? `${path.join('.')}: ` : '';
      const message = `${label}${describe(error)}`;
      if (seen.has(message)) return [];
      seen.add(message);
      return [problem(text, from, to, message)];
    })
    .sort((a, b) => a.from - b.from);
}

function syntaxProblem(text: string): JsonProblem {
  if (text.trim() === '') return problem(text, 0, 0, 'Enter a JSON value.');
  const error = firstSyntaxError(parseJsonTree(text));
  if (!error) return problem(text, text.length, text.length, 'The JSON is not complete.');
  return problem(text, error.from, Math.min(error.to || error.from + 1, text.length), 'This is not valid JSON here.');
}

export function checkJson(text: string, schema: JsonSchema): JsonCheck {
  let value: Json;
  try {
    value = JSON.parse(text) as Json;
  } catch {
    return { value: undefined, problems: [syntaxProblem(text)] };
  }
  const validate = validatorFor(schema);
  return { value, problems: validate(value) ? [] : schemaProblems(text, validate.errors ?? []) };
}

export function formatJson(value: Json | undefined): string {
  return value === undefined ? '' : JSON.stringify(value, null, 2);
}
