import { computed } from 'vue';
import type { Json, ViewRow } from '@crm/core';
import { useFieldDefinitions, type FieldDefinition } from '../useFields';
import { asObject } from './json';

export type ShownField = Pick<FieldDefinition, 'key' | 'label' | 'type' | 'options'> & { readonly key: string; readonly builtIn: boolean };

export const BUILT_IN_COMPANY_FIELDS: readonly ShownField[] = [
  { key: 'name', label: 'Name', type: 'text', options: {}, builtIn: true },
  { key: 'legal_name', label: 'Legal name', type: 'text', options: {}, builtIn: true },
  { key: 'tax_no', label: 'Tax number', type: 'text', options: {}, builtIn: true },
  { key: 'reg_no', label: 'Registration number', type: 'text', options: {}, builtIn: true },
  { key: 'phone', label: 'Phone', type: 'text', options: {}, builtIn: true },
  { key: 'address', label: 'Address', type: 'text', options: {}, builtIn: true },
];

const BUILT_IN_KEYS: ReadonlySet<string> = new Set(BUILT_IN_COMPANY_FIELDS.map((f) => f.key));

export function useCompanyFields() {
  const definitions = useFieldDefinitions('company');
  const fields = computed<ShownField[]>(() => [
    ...BUILT_IN_COMPANY_FIELDS,
    ...definitions.definitions.value
      .filter((d): d is FieldDefinition & { key: string } => !!d.key && !BUILT_IN_KEYS.has(d.key))
      .map((d) => ({ key: d.key, label: d.label, type: d.type, options: d.options, builtIn: false })),
  ]);
  const byKey = computed(() => new Map(fields.value.map((f) => [f.key, f])));
  return { fields, byKey, isLoading: definitions.isLoading, error: definitions.error, refetch: definitions.refetch };
}

type CompanyValues = Pick<ViewRow<'company_detail'>, 'attributes'> & Partial<Record<string, unknown>>;

export function companyValue(company: CompanyValues, key: string): Json {
  if (BUILT_IN_KEYS.has(key)) return (company[key] as Json | undefined) ?? null;
  return asObject(company.attributes)[key] ?? null;
}
