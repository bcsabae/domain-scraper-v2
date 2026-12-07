import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import type { Json, ViewRow } from '@crm/core';
import { useView } from './useView';

export type FieldEntity = 'company' | 'contact' | 'enrollment' | 'deal';
export type FieldType = 'text' | 'number' | 'boolean' | 'date' | 'select' | 'url';
export type FieldDefinition = ViewRow<'field_definitions'>;

export const FIELD_TYPES: readonly FieldType[] = ['text', 'number', 'boolean', 'date', 'select', 'url'];

export function fieldType(definition: Pick<FieldDefinition, 'type'>): FieldType {
  return (FIELD_TYPES as readonly string[]).includes(definition.type) ? (definition.type as FieldType) : 'text';
}

export function fieldChoices(definition: Pick<FieldDefinition, 'options'>): string[] {
  const options = definition.options as { choices?: Json } | null;
  return Array.isArray(options?.choices) ? options.choices.filter((c): c is string => typeof c === 'string') : [];
}

export function useFieldDefinitions(
  entity: MaybeRefOrGetter<FieldEntity>,
  campaignId: MaybeRefOrGetter<string | null | undefined> = null,
) {
  const result = useView('field_definitions', () => {
    const campaign = toValue(campaignId);
    return {
      filters: [{ column: 'entity', op: 'eq', value: toValue(entity) }],
      or: campaign ? `campaign_id.is.null,campaign_id.eq.${campaign}` : 'campaign_id.is.null',
      order: [{ column: 'label' }],
      count: null,
    };
  });
  const byKey = computed(() => new Map(result.rows.value.filter((d) => d.key).map((d) => [d.key as string, d])));
  return { ...result, definitions: result.rows, byKey };
}
