import type { JsonSchema } from './jsonSchema';

export const SIGNAL_KINDS = ['contains', 'contains_any', 'pattern'] as const;
export type SignalKind = (typeof SIGNAL_KINDS)[number];
export const SIGNAL_TARGETS = ['text', 'html'] as const;

const textValue: JsonSchema = { type: 'string', minLength: 1 };
const textList: JsonSchema = { type: 'array', minItems: 1, items: textValue };

export function signalValueSchema(kind: SignalKind): JsonSchema {
  return kind === 'contains_any' ? textList : textValue;
}
