<script setup lang="ts">
import { computed, ref } from 'vue';
import { useAction, useSettingsReport, useSuppressions } from '@crm/vue';
import Button from '../../primitives/Button.vue';
import Input from '../../primitives/Input.vue';
import ActionButton from '../../parts/ActionButton.vue';
import StateView from '../../parts/StateView.vue';
import { formatDate } from '../../parts/format';
import FormField from '../../parts/FormField.vue';
import SaveBar from '../../parts/SaveBar.vue';
import Select from '../../primitives/Select.vue';
import { SUPPRESSION_KINDS, suppressionProblem, type SuppressionKind } from './suppressionInput';

const props = withDefaults(defineProps<{ pageSize?: number }>(), { pageSize: 25 });

const list = useSuppressions(() => props.pageSize);
const kind = ref<SuppressionKind>('email');
const value = ref('');
const reason = ref('');
const currentProblem = computed(() => suppressionProblem(kind.value, value.value));
const problem = computed(() => (value.value.trim() ? currentProblem.value : null));
const saved = ref(false);
const add = useAction('add_suppression');
const kindLabel = (k: string) => SUPPRESSION_KINDS.find((option) => option.value === k)?.label ?? k;

async function submit(): Promise<boolean> {
  if (currentProblem.value) return false;
  saved.value = false;
  if ((await add.trigger({ p_kind: kind.value, p_value: value.value.trim(), ...(reason.value.trim() ? { p_reason: reason.value.trim() } : {}) })) === null) return false;
  value.value = '';
  reason.value = '';
  saved.value = true;
  return true;
}

useSettingsReport({ dirty: () => !!value.value.trim(), saved, save: submit, invalid: () => !!currentProblem.value });
</script>

<template>
  <div class="flex flex-col gap-4">
    <form class="flex flex-col gap-3" novalidate @submit.prevent="submit">
      <div class="grid grid-cols-[12rem_1fr_1fr] gap-3">
        <FormField label="Kind">
          <Select v-model="kind" :options="SUPPRESSION_KINDS" />
        </FormField>
        <FormField label="Value" :error="problem">
          <Input v-model="value" :invalid="!!problem" />
        </FormField>
        <FormField label="Reason" optional hint="Who asked and when; the owner will need it.">
          <Input v-model="reason" />
        </FormField>
      </div>
      <SaveBar
        label="Add to do-not-contact"
        :pending="add.pending.value"
        :disabled="!!currentProblem"
        :allowed="add.allowed.value"
        :error="add.error.value"
        @save="submit"
      />
    </form>
    <StateView
      :loading="list.isLoading.value"
      :error="list.error.value"
      :empty="list.rows.value.length === 0"
      empty-text="Nobody is on the do-not-contact list."
      @retry="list.refetch()"
    >
      <table class="w-full text-sm">
        <thead class="text-left text-muted-foreground">
          <tr class="border-b border-border">
            <th class="py-2 pr-2 font-medium">Kind</th>
            <th class="py-2 pr-2 font-medium">Value</th>
            <th class="py-2 pr-2 font-medium">Reason</th>
            <th class="py-2 pr-2 font-medium">Added</th>
            <th class="py-2 font-medium"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="entry in list.rows.value" :key="entry.id" class="border-b border-border">
            <td class="py-2 pr-2">{{ kindLabel(entry.kind) }}</td>
            <td class="py-2 pr-2 font-medium">{{ entry.value }}</td>
            <td class="py-2 pr-2 text-muted-foreground">{{ entry.reason ?? '—' }}</td>
            <td class="py-2 pr-2 text-muted-foreground">{{ formatDate(entry.created_at) }}</td>
            <td class="py-2 text-right">
              <ActionButton
                action="remove_suppression"
                :args="{ p_id: entry.id }"
                size="sm"
                variant="ghost"
                :confirm="{ title: `Lift the block on ${entry.value}?`, text: 'Emails to it can be drafted and sent again.', confirmLabel: 'Lift', destructive: true }"
              >
                Lift<span class="sr-only"> block on {{ entry.value }}</span>
              </ActionButton>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="list.pageCount.value !== null && list.pageCount.value > 1" class="flex items-center justify-end gap-2 text-sm">
        <Button size="sm" :disabled="!list.hasPrevious.value" @click="list.previous()">Previous</Button>
        <span>Page {{ list.pageIndex.value + 1 }} of {{ list.pageCount.value }}</span>
        <Button size="sm" :disabled="!list.hasNext.value" @click="list.next()">Next</Button>
      </div>
    </StateView>
  </div>
</template>
