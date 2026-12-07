<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Json } from '@crm/core';
import { useAction, useFieldDefinitions, usePagedView, useRow, useView } from '@crm/vue';
import { ActionButton, ActionError, Button, FactSource, FieldInput, FieldValue, jobErrorText, StateView, StatusChip } from '@crm/ui';

const companies = usePagedView('companies', {
  columns: ['id', 'name', 'domain', 'attributes', 'created_at'],
  filters: [{ column: 'archived_at', op: 'is', value: null }],
  order: [{ column: 'created_at', ascending: false }],
}, { pageSize: 5 });

const fields = useFieldDefinitions('company');
const selectedId = ref<string | null>(null);
watch(companies.rows, (rows) => {
  if (!rows.some((r) => r.id === selectedId.value)) selectedId.value = rows[0]?.id ?? null;
});

const company = useRow('company_detail', selectedId);
const latestCrawl = computed(() => company.row.value?.latest_crawl as { status?: string; error?: string | null } | null);
const facts = useView('facts', () => ({
  columns: ['id', 'field_key', 'value', 'source', 'source_url', 'observed_at'],
  filters: [
    { column: 'subject_id', op: 'eq', value: selectedId.value },
    { column: 'retracted_at', op: 'is', value: null },
  ],
  order: [{ column: 'observed_at', ascending: false }],
  count: null,
}), { enabled: () => selectedId.value !== null });

const jobs = useView('jobs', { columns: ['id', 'kind', 'status', 'last_error', 'company_id'], order: [{ column: 'updated_at', ascending: false }], page: { index: 0, size: 5 } });

const draft = ref<Record<string, Json | undefined>>({});
watch(() => company.row.value?.id, () => {
  draft.value = { ...((company.row.value?.attributes as Record<string, Json>) ?? {}) };
});
const editable = computed(() => fields.definitions.value.filter((d) => d.key && !['name', 'domain'].includes(d.key)));
const saveFields = useAction('set_fields');
const queueCrawl = useAction('queue_crawl');

function attribute(row: { attributes: Json }, key: string): Json | undefined {
  return (row.attributes as Record<string, Json> | null)?.[key];
}

function demoCompanyArgs() {
  const suffix = Math.random().toString(36).slice(2, 7);
  return { p_values: { name: `Demo ${suffix} Kft.` }, p_presences: [{ kind: 'domain', url: `demo-${suffix}.example` }] };
}

function changedValues() {
  const before = (company.row.value?.attributes as Record<string, Json>) ?? {};
  return Object.fromEntries(editable.value.map((d) => d.key as string).filter((k) => draft.value[k] !== before[k]).map((k) => [k, draft.value[k] ?? null]));
}
</script>

<template>
  <div class="flex flex-col gap-8">
    <section class="flex flex-col gap-3">
      <div class="flex items-center justify-between">
        <h2 class="text-lg font-semibold">Companies</h2>
        <ActionButton action="upsert_company" :args="demoCompanyArgs" variant="primary">Add a demo company</ActionButton>
      </div>
      <div class="rounded-md border border-border bg-surface">
        <StateView
          :loading="companies.isLoading.value"
          :error="companies.error.value"
          :empty="companies.rows.value.length === 0"
          empty-text="No companies yet. Add a demo company."
          @retry="companies.refetch()"
        >
          <table class="w-full text-sm">
            <thead class="text-left text-muted-foreground">
              <tr class="border-b border-border">
                <th class="px-3 py-2 font-medium">Name</th>
                <th class="px-3 py-2 font-medium">Domain</th>
                <th v-for="d in editable.slice(0, 2)" :key="d.id" class="px-3 py-2 font-medium">{{ d.label }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in companies.rows.value"
                :key="row.id"
                class="cursor-pointer border-b border-border last:border-0 hover:bg-muted"
                :class="row.id === selectedId ? 'bg-muted' : undefined"
                @click="selectedId = row.id"
              >
                <td class="px-3 py-2">{{ row.name }}</td>
                <td class="px-3 py-2 text-muted-foreground">{{ row.domain ?? '—' }}</td>
                <td v-for="d in editable.slice(0, 2)" :key="d.id" class="px-3 py-2">
                  <FieldValue :definition="d" :value="attribute(row, d.key as string)" />
                </td>
              </tr>
            </tbody>
          </table>
          <div class="flex items-center justify-between border-t border-border px-3 py-2 text-sm text-muted-foreground">
            <span>{{ companies.total.value ?? '…' }} companies · page {{ companies.pageIndex.value + 1 }} of {{ companies.pageCount.value ?? '…' }}</span>
            <span class="flex gap-2">
              <Button size="sm" :disabled="!companies.hasPrevious.value" @click="companies.previous()">Previous</Button>
              <Button size="sm" :disabled="!companies.hasNext.value" @click="companies.next()">Next</Button>
            </span>
          </div>
        </StateView>
      </div>
    </section>

    <section v-if="selectedId" class="flex flex-col gap-3">
      <div class="flex items-center justify-between">
        <h2 class="text-lg font-semibold">{{ company.row.value?.name ?? '…' }}</h2>
        <div class="flex items-start gap-2">
          <StatusChip
            label="Crawl"
            :status="latestCrawl?.status"
            :error="jobErrorText(latestCrawl?.error)"
            retryable
            :retrying="queueCrawl.pending.value"
            @retry="queueCrawl.trigger({ p_company_ids: [selectedId] })"
          />
          <ActionButton action="add_note" :args="{ p_subject: { company_id: selectedId }, p_text: '' }" :reason="{ arg: 'p_text', title: 'Add a note', label: 'Note', required: true, submitLabel: 'Add note' }" size="sm">Add note</ActionButton>
          <ActionButton
            action="archive"
            :args="{ p_entity: 'company', p_id: selectedId }"
            :confirm="{ title: 'Archive this company?', text: 'It disappears from lists. You can restore it later.', confirmLabel: 'Archive', destructive: true }"
            size="sm"
            variant="danger"
          >Archive</ActionButton>
          <ActionButton action="erase_company" :args="{ p_company_id: selectedId }" :confirm="{ title: 'Erase all personal data?', confirmLabel: 'Erase', destructive: true }" size="sm" variant="danger" when-not-allowed="disable">Erase (owner)</ActionButton>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-6">
        <form class="flex flex-col gap-3 rounded-md border border-border bg-surface p-4" @submit.prevent="saveFields.trigger({ p_entity: 'company', p_id: selectedId, p_values: changedValues() })">
          <h3 class="font-medium">Fields</h3>
          <StateView :loading="fields.isLoading.value" :error="fields.error.value" :empty="editable.length === 0" empty-text="No custom fields. Install a pack or define fields.">
            <label v-for="d in editable" :key="d.id" class="flex flex-col gap-1 text-sm">
              <span>{{ d.label }}</span>
              <FieldInput v-model="draft[d.key as string]" :definition="d" />
            </label>
            <ActionError :error="saveFields.error.value" variant="block" />
            <Button type="submit" variant="primary" :pending="saveFields.pending.value" :disabled="Object.keys(changedValues()).length === 0">Save</Button>
          </StateView>
        </form>

        <div class="flex flex-col gap-3 rounded-md border border-border bg-surface p-4">
          <h3 class="font-medium">Values with their source</h3>
          <StateView :loading="facts.isLoading.value" :error="facts.error.value" :empty="facts.rows.value.length === 0" empty-text="No values yet.">
            <ul class="flex flex-col gap-2 text-sm">
              <li v-for="fact in facts.rows.value" :key="fact.id" class="flex items-center justify-between gap-3">
                <span class="text-muted-foreground">{{ fields.byKey.value.get(fact.field_key ?? '')?.label ?? fact.field_key }}</span>
                <FactSource :definition="fields.byKey.value.get(fact.field_key ?? '') ?? { type: 'text' }" :fact="fact" />
              </li>
            </ul>
          </StateView>
        </div>
      </div>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-lg font-semibold">Latest jobs</h2>
      <div class="rounded-md border border-border bg-surface p-4">
        <StateView :loading="jobs.isLoading.value" :error="jobs.error.value" :empty="jobs.rows.value.length === 0" empty-text="No jobs yet.">
          <ul class="flex flex-col gap-2 text-sm">
            <li v-for="job in jobs.rows.value" :key="job.id" class="flex items-center justify-between">
              <span>{{ job.kind }}</span>
              <StatusChip :status="job.status" :error="jobErrorText(job.last_error)" />
            </li>
          </ul>
        </StateView>
      </div>
    </section>
  </div>
</template>
