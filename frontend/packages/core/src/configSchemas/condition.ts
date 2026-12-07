import type { JsonSchema } from './jsonSchema';

export const CONDITION_OPS = ['eq', 'neq', 'in', 'contains', 'gt', 'gte', 'lt', 'lte', 'exists', 'missing'] as const;
export type ConditionOp = (typeof CONDITION_OPS)[number];
export const VALUELESS_OPS: readonly ConditionOp[] = ['exists', 'missing'];

const groupOf = (key: 'all' | 'any'): JsonSchema => ({
  properties: { [key]: { type: 'array', items: { $ref: '#/$defs/condition' } } },
});

const test: JsonSchema = {
  required: ['field', 'op'],
  properties: {
    field: { type: 'string', minLength: 1 },
    op: { enum: [...CONDITION_OPS] },
    value: {},
  },
  additionalProperties: false,
  if: { required: ['op'], properties: { op: { const: 'in' } } },
  then: { required: ['value'], properties: { value: { type: 'array' } } },
};

export const conditionSchema: JsonSchema = {
  $defs: {
    condition: {
      type: 'object',
      if: { required: ['all'] },
      then: groupOf('all'),
      else: {
        if: { required: ['any'] },
        then: groupOf('any'),
        else: {
          if: { required: ['not'] },
          then: { properties: { not: { $ref: '#/$defs/condition' } } },
          else: { if: { minProperties: 1 }, then: test },
        },
      },
    },
  },
  $ref: '#/$defs/condition',
};

export const optionalConditionSchema: JsonSchema = {
  $defs: conditionSchema.$defs,
  type: ['object', 'null'],
  if: { type: 'object' },
  then: { $ref: '#/$defs/condition' },
};
