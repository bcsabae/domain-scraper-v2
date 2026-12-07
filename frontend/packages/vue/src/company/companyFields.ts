import { computed } from 'vue';
import { asObject, type Json, type ViewRow } from '@crm/core';
import { useFieldDefinitions, type FieldDefinition } from '../useFields';

export type ShownField = Pick<FieldDefinition, 'type' | 'options'> & {
  readonly key: string;
  readonly label: string | null;
  readonly builtIn: boolean;
};

export const BUILT_IN_COMPANY_FIELD_KEYS = ['name', 'legal_name', 'tax_no', 'reg_no', 'phone', 'address'] as const;

const BUILT_IN_KEYS: ReadonlySet<string> = new Set(BUILT_IN_COMPANY_FIELD_KEYS);

const BUILT_IN_FIELDS: readonly ShownField[] = BUILT_IN_COMPANY_FIELD_KEYS.map((key) => ({ key, label: null, type: 'text', options: {}, builtIn: true }));

export function useCompanyFields() {
  const definitions = useFieldDefinitions('company');
  const fields = computed<ShownField[]>(() => [
    ...BUILT_IN_FIELDS,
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
