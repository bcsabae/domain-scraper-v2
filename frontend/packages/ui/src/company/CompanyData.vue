<script setup lang="ts">
import { computed, ref } from 'vue';
import { useCompanyData } from '@crm/vue';
import FactSource from '../parts/FactSource.vue';
import FieldValue from '../parts/FieldValue.vue';
import StateView from '../parts/StateView.vue';
import { labeledField, type LabeledField } from '../parts/companyFieldLabels';

const props = withDefaults(defineProps<{ companyId: string | null | undefined; fieldKeys?: readonly string[] | null }>(), { fieldKeys: null });

const data = useCompanyData(() => props.companyId);
const expanded = ref<Set<string>>(new Set());

const shown = computed<LabeledField[]>(() => {
  const fields = props.fieldKeys ? props.fieldKeys.flatMap((key) => data.fieldsByKey.value.get(key) ?? []) : data.fields.value.filter((f) => data.hasData(f.key));
  return fields.map(labeledField);
});

const facts = (key: string) => data.factsByField.value.get(key) ?? [];

function toggle(key: string) {
  const next = new Set(expanded.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  expanded.value = next;
}
</script>

<template>
  <section class="flex flex-col gap-2" aria-label="Company data">
    <h3 class="text-sm font-semibold">Data with sources</h3>
    <StateView :loading="data.isLoading.value" :error="data.error.value" :empty="!data.company.value || shown.length === 0" empty-text="No data yet." @retry="data.refetch()">
      <dl class="flex flex-col divide-y divide-border rounded-md border border-border">
        <div v-for="field in shown" :key="field.key" class="grid grid-cols-[10rem_1fr] gap-3 px-3 py-2 text-sm">
          <dt class="text-muted-foreground">{{ field.label }}</dt>
          <dd class="flex flex-col gap-1">
            <span class="flex flex-wrap items-center gap-2">
              <FactSource v-if="data.latestFact(field.key)" :definition="field" :fact="data.latestFact(field.key)!" />
              <FieldValue v-else :definition="field" :value="data.value(field.key)" />
              <button
                v-if="facts(field.key).length > 1"
                type="button"
                class="text-xs text-primary hover:underline"
                :aria-expanded="expanded.has(field.key)"
                @click="toggle(field.key)"
              >{{ expanded.has(field.key) ? 'Hide other values' : `${facts(field.key).length - 1} other values` }}</button>
            </span>
            <ul v-if="expanded.has(field.key)" class="flex flex-col gap-1 border-l-2 border-border pl-2 text-xs text-muted-foreground">
              <li v-for="fact in facts(field.key).slice(1)" :key="fact.id"><FactSource :definition="field" :fact="fact" /></li>
            </ul>
          </dd>
        </div>
      </dl>
    </StateView>
  </section>
</template>
