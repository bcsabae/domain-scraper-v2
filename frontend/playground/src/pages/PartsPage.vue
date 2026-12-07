<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Json } from '@crm/core';
import { crawlState, useAction, useFieldDefinitions, useLatestJobs, useNotices, usePagedView, useRow, useView } from '@crm/vue';
import { ActionButton, ActionError, Button, CellText, CompanyData, FieldInput, FieldValue, jobErrorText, StateView, StatusChip } from '@crm/ui';

const companies = usePagedView('companies', {
  columns: ['id', 'name', 'domain', 'attributes', 'created_at'],
  filters: [{ column: 'archived_at', op: 'is', value: null }],
  order: [{ column: 'created_at', ascending: false }],
}, { pageSize: 5 });

const notices = useNotices();
const fields = useFieldDefinitions('company');
const selectedId = ref<string | null>(null);
watch(companies.rows, (rows) => {
  if (!rows.some((r) => r.id === selectedId.value)) selectedId.value = rows[0]?.id ?? null;
});

const company = useRow('company_detail', selectedId);
const companyName = computed(() => company.row.value?.name ?? 'this company');

const latestCrawl = computed(() => company.row.value?.latest_crawl as { status?: string; finished_at?: string | null } | null);
const crawlJob = useLatestJobs(() => [
  { column: 'company_id', op: 'eq', value: selectedId.value },
  { column: 'kind', op: 'eq', value: 'crawl' },
], { enabled: () => selectedId.value !== null });
const crawl = computed(() => {
  const job = crawlJob.latest.value;
  return crawlState({
    crawl_status: latestCrawl.value?.status ?? null,
    crawl_error: null,
    crawl_finished_at: latestCrawl.value?.finished_at ?? null,
    latest_jobs: job ? { crawl: { status: job.status, last_error: job.last_error, updated_at: job.updated_at } } : null,
  });
});

const jobs = useView('jobs', { columns: ['id', 'kind', 'status', 'last_error', 'company_id'], order: [{ column: 'updated_at', ascending: false }], page: { index: 0, size: 5 } });
const jobCompanyIds = computed(() => [...new Set(jobs.rows.value.flatMap((job) => (job.company_id ? [job.company_id] : [])))]);
const jobCompanies = useView('companies', () => ({
  columns: ['id', 'name', 'domain'],
  filters: [{ column: 'id', op: 'in', value: jobCompanyIds.value }],
  count: null,
}), { enabled: () => jobCompanyIds.value.length > 0 });
const jobCompanyName = (companyId: string | null) => {
  const found = jobCompanies.rows.value.find((row) => row.id === companyId);
  return found ? (found.name ?? found.domain) : null;
};

const draft = ref<Record<string, Json | undefined>>({});
const invalid = ref<Record<string, boolean>>({});
watch(() => company.row.value?.id, () => {
  draft.value = { ...((company.row.value?.attributes as Record<string, Json>) ?? {}) };
  invalid.value = {};
});
const editable = computed(() => fields.definitions.value.filter((d) => d.key && !['name', 'domain'].includes(d.key)));
const invalidCount = computed(() => Object.values(invalid.value).filter(Boolean).length);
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

function markInvalid(key: string, problem: string | null) {
  invalid.value = { ...invalid.value, [key]: problem !== null };
}

function save() {
  if (!selectedId.value || invalidCount.value > 0) return;
  saveFields.run({ p_entity: 'company', p_id: selectedId.value, p_values: changedValues() }).then(
    () => notices.show({ text: `Saved ${companyName.value}.` }),
    () => undefined,
  );
}

function retryCrawl() {
  if (!selectedId.value) return;
  void queueCrawl.trigger({ p_company_ids: [selectedId.value] }).then((count) => {
    if (count === null) return;
    notices.show(count === 0 ? { text: 'Nothing was queued: the crawl is already queued or up to date.', tone: 'info' } : { text: `Crawl queued for ${companyName.value}.` });
  });
}
</script>

<template>
  <div class="flex flex-col gap-8">
    <section class="flex flex-col gap-3">
      <div class="flex items-center justify-between">
        <h2 class="text-lg font-semibold">Companies</h2>
        <ActionButton action="upsert_company" :args="demoCompanyArgs" variant="primary" done-notice="Demo company added.">Add a demo company</ActionButton>
      </div>
      <div class="overflow-x-auto rounded-md border border-border bg-surface">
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
                <td class="px-3 py-2"><CellText :text="row.name" /></td>
                <td class="px-3 py-2 text-muted-foreground"><CellText :text="row.domain" /></td>
                <td v-for="d in editable.slice(0, 2)" :key="d.id" class="px-3 py-2">
                  <FieldValue :definition="d" :value="attribute(row, d.key as string)" truncate />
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
          <span class="inline-flex flex-col gap-1">
            <StatusChip
              label="Crawl"
              :status="crawl.status"
              :error="jobErrorText(crawl.error)"
              :retryable="queueCrawl.allowed.value"
              :retrying="queueCrawl.pending.value"
              @retry="retryCrawl"
            />
            <ActionError :error="queueCrawl.error.value" />
          </span>
          <ActionButton
            action="add_note"
            :args="{ p_subject: { company_id: selectedId }, p_text: '' }"
            :reason="{ arg: 'p_text', title: `Add a note to ${companyName}`, label: 'Note', required: true, submitLabel: 'Add note' }"
            done-notice="Note added."
            size="sm"
          >Add note</ActionButton>
          <ActionButton
            action="archive"
            :args="{ p_entity: 'company', p_id: selectedId }"
            :confirm="{ title: `Archive ${companyName}?`, text: 'It disappears from lists. You can restore it later.', confirmLabel: 'Archive' }"
            :done-notice="`Archived ${companyName}.`"
            size="sm"
          >Archive</ActionButton>
          <ActionButton
            action="erase_company"
            :args="{ p_company_id: selectedId }"
            :confirm="{ title: `Erase all personal data of ${companyName}?`, text: 'This cannot be undone.', confirmLabel: 'Erase', destructive: true }"
            :done-notice="`Erased the personal data of ${companyName}.`"
            size="sm"
            variant="danger"
            when-not-allowed="disable"
          >Erase (owner)</ActionButton>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-6">
        <form class="flex flex-col gap-3 rounded-md border border-border bg-surface p-4" @submit.prevent="save">
          <h3 class="font-medium">Fields</h3>
          <StateView :loading="fields.isLoading.value" :error="fields.error.value" :empty="editable.length === 0" empty-text="No custom fields. Install a pack or define fields.">
            <label v-for="d in editable" :key="d.id" class="flex flex-col gap-1 text-sm">
              <span>{{ d.label }}</span>
              <FieldInput v-model="draft[d.key as string]" :definition="d" @invalid="markInvalid(d.key as string, $event)" />
            </label>
            <ActionError :error="saveFields.error.value" variant="block" />
            <div class="flex items-center justify-end gap-3">
              <span v-if="invalidCount > 0" class="text-sm text-danger" role="status">Fix {{ invalidCount }} {{ invalidCount === 1 ? 'field' : 'fields' }} above</span>
              <Button type="submit" variant="primary" :pending="saveFields.pending.value" :disabled="invalidCount > 0 || Object.keys(changedValues()).length === 0">Save</Button>
            </div>
          </StateView>
        </form>

        <div class="self-start rounded-md border border-border bg-surface p-4">
          <CompanyData :company-id="selectedId" />
        </div>
      </div>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-lg font-semibold">Latest jobs</h2>
      <div class="rounded-md border border-border bg-surface p-4">
        <StateView :loading="jobs.isLoading.value" :error="jobs.error.value" :empty="jobs.rows.value.length === 0" empty-text="No jobs yet.">
          <ul class="flex flex-col gap-2 text-sm">
            <li v-for="job in jobs.rows.value" :key="job.id" class="flex items-center justify-between gap-3">
              <span class="flex min-w-0 items-center gap-2">
                <span class="font-medium">{{ job.kind }}</span>
                <CellText :text="jobCompanyName(job.company_id)" class="text-muted-foreground" />
              </span>
              <StatusChip :status="job.status" :error="jobErrorText(job.last_error)" />
            </li>
          </ul>
        </StateView>
      </div>
    </section>
  </div>
</template>
