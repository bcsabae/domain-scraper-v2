<script setup lang="ts">
import { computed, ref } from 'vue';
import { useView, type BoardFilter } from '@crm/vue';
import Input from '../../primitives/Input.vue';
import Select from '../../primitives/Select.vue';

const model = defineModel<string | null>({ required: true });
const props = defineProps<{ campaignId?: string | null; label?: string }>();

const search = ref('');
const filters = computed<BoardFilter[]>(() => [
  ...(props.campaignId ? [{ column: 'campaign_id', op: 'eq', value: props.campaignId } as const] : []),
  ...(search.value.trim() ? [{ column: 'company_name', op: 'ilike', value: `%${search.value.trim()}%` } as const] : []),
]);
const leads = useView('campaign_board', () => ({
  columns: ['id', 'company_name', 'contact_name', 'contact_email'],
  filters: filters.value,
  order: [{ column: 'created_at', ascending: false }],
  page: { index: 0, size: 50 },
  count: null,
}));
const options = computed(() =>
  leads.rows.value.map((lead) => ({
    value: lead.id,
    label: [lead.company_name ?? 'Unnamed company', lead.contact_name ?? lead.contact_email].filter(Boolean).join(' · '),
  })),
);
const value = computed({ get: () => model.value ?? '', set: (next: string) => (model.value = next || null) });
</script>

<template>
  <div class="flex gap-2">
    <Input v-model="search" class="w-48" placeholder="Search companies" :aria-label="`${label ?? 'Lead'} search`" />
    <Select
      v-model="value"
      class="flex-1"
      :options="options"
      :placeholder="leads.isLoading.value ? 'Loading leads…' : options.length ? 'Choose a lead…' : 'No leads found'"
      :aria-label="label ?? 'Lead'"
    />
  </div>
</template>
