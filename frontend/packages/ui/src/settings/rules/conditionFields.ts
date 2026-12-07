import { fieldChoices, fieldType, type FieldDefinition } from '@crm/vue';

export type ValueType = 'text' | 'number' | 'boolean';

export interface ConditionField {
  readonly key: string;
  readonly label: string;
  readonly type: ValueType;
  readonly choices?: readonly string[];
}

const text = (key: string, label: string, choices?: readonly string[]): ConditionField => ({ key, label, type: 'text', ...(choices ? { choices } : {}) });

export const LEAD_BUILT_IN_FIELDS: readonly ConditionField[] = [
  text('crawl_status', 'Crawl status', ['done', 'empty', 'failed']),
  text('name', 'Company name'),
  text('legal_name', 'Legal name'),
  text('country', 'Country'),
  text('tax_no', 'Tax number'),
  text('reg_no', 'Registration number'),
  text('phone', 'Company phone'),
  text('address', 'Address'),
  text('source', 'Source'),
  text('full_name', 'Contact name'),
  text('email', 'Contact email'),
  text('phone_e164', 'Contact phone'),
  text('role', 'Contact role'),
];

function valueTypeOf(definition: Pick<FieldDefinition, 'type'>): ValueType {
  const type = fieldType(definition);
  return type === 'number' || type === 'boolean' ? type : 'text';
}

export function definitionFields(definitions: readonly FieldDefinition[]): ConditionField[] {
  return definitions
    .filter((definition) => definition.key)
    .map((definition) => {
      const choices = fieldChoices(definition);
      return { key: definition.key as string, label: definition.label, type: valueTypeOf(definition), ...(choices.length ? { choices } : {}) };
    });
}

export function mergeFields(...lists: readonly (readonly ConditionField[])[]): ConditionField[] {
  const byKey = new Map<string, ConditionField>();
  for (const list of lists) for (const field of list) if (!byKey.has(field.key)) byKey.set(field.key, field);
  return [...byKey.values()];
}
