import type { ShownField } from '@crm/vue';

export const BUILT_IN_COMPANY_FIELD_LABELS: Readonly<Record<string, string>> = {
  name: 'Name',
  legal_name: 'Legal name',
  tax_no: 'Tax number',
  reg_no: 'Registration number',
  phone: 'Phone',
  address: 'Address',
};

export type LabeledField = ShownField & { readonly label: string };

export function labeledField(field: ShownField): LabeledField {
  return { ...field, label: field.label ?? BUILT_IN_COMPANY_FIELD_LABELS[field.key] ?? field.key };
}
