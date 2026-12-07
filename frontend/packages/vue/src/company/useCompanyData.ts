import { computed, type MaybeRefOrGetter } from 'vue';
import type { Json } from '@crm/core';
import { combineReads } from '../combineReads';
import { useRow } from '../useView';
import { companyValue, useCompanyFields } from './companyFields';
import { useFacts, type FactRow } from './facts';

export function useCompanyData(companyId: MaybeRefOrGetter<string | null | undefined>) {
  const company = useRow('company_detail', companyId);
  const fields = useCompanyFields();
  const facts = useFacts(companyId);
  return {
    company: company.row,
    fields: fields.fields,
    fieldsByKey: fields.byKey,
    factsByField: facts.byField,
    value: (key: string): Json => (company.row.value ? companyValue(company.row.value, key) : null),
    latestFact: (key: string): FactRow | null => facts.byField.value.get(key)?.[0] ?? null,
    hasData: (key: string) => facts.byField.value.has(key) || (company.row.value !== null && companyValue(company.row.value, key) !== null),
    ...combineReads(company, fields, facts),
    companyLoading: computed(() => company.isLoading.value || fields.isLoading.value),
  };
}
