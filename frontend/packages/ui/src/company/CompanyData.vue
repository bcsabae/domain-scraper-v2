<script setup lang="ts">
import { computed, ref } from 'vue';
import { companyValue, useCompanyFields, useFacts, useRow, type ShownField } from '@crm/vue';
import FactSource from '../parts/FactSource.vue';
import FieldValue from '../parts/FieldValue.vue';
import StateView from '../parts/StateView.vue';

const props = withDefaults(defineProps<{ companyId: string | null | undefined; fieldKeys?: readonly string[] | null }>(), { fieldKeys: null });

const company = useRow('company_detail', () => props.companyId);
const fields = useCompanyFields();
const facts = useFacts(() => props.companyId);
const expanded = ref<Set<string>>(new Set());

const shown = computed<ShownField[]>(() => {
  if (props.fieldKeys) return props.fieldKeys.flatMap((key) => fields.byKey.value.get(key) ?? []);
  const row = company.row.value;
  return fields.fields.value.filter((f) => facts.byField.value.has(f.key) || (row !== null && companyValue(row, f.key) !== null));
});

function toggle(key: string) {
  const next = new Set(expanded.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  expanded.value = next;
}

const loading = computed(() => company.isLoading.value || fields.isLoading.value || facts.isLoading.value);
const error = computed(() => company.error.value ?? fields.error.value ?? facts.error.value);
</script>

<template>
  <section class="flex flex-col gap-2" aria-label="Company data">
    <h3 class="text-sm font-semibold">Data with sources</h3>
    <StateView :loading="loading" :error="error" :empty="!company.row.value || shown.length === 0" empty-text="No data yet." @retry="company.refetch(); fields.refetch(); facts.refetch()">
      <dl class="flex flex-col divide-y divide-border rounded-md border border-border">
        <div v-for="field in shown" :key="field.key" class="grid grid-cols-[10rem_1fr] gap-3 px-3 py-2 text-sm">
          <dt class="text-muted-foreground">{{ field.label }}</dt>
          <dd class="flex flex-col gap-1">
            <span class="flex flex-wrap items-center gap-2">
              <FactSource v-if="facts.byField.value.get(field.key)?.[0]" :definition="field" :fact="facts.byField.value.get(field.key)![0]!" />
              <FieldValue v-else :definition="field" :value="company.row.value ? companyValue(company.row.value, field.key) : null" />
              <button
                v-if="(facts.byField.value.get(field.key)?.length ?? 0) > 1"
                type="button"
                class="text-xs text-primary hover:underline"
                :aria-expanded="expanded.has(field.key)"
                @click="toggle(field.key)"
              >{{ expanded.has(field.key) ? 'Hide other values' : `${(facts.byField.value.get(field.key)?.length ?? 1) - 1} other values` }}</button>
            </span>
            <ul v-if="expanded.has(field.key)" class="flex flex-col gap-1 border-l-2 border-border pl-2 text-xs text-muted-foreground">
              <li v-for="fact in facts.byField.value.get(field.key)!.slice(1)" :key="fact.id"><FactSource :definition="field" :fact="fact" /></li>
            </ul>
          </dd>
        </div>
      </dl>
    </StateView>
  </section>
</template>
