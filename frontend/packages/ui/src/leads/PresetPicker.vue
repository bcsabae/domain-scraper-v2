<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useLeadPresets } from '@crm/vue';
import Button from '../primitives/Button.vue';
import Dialog from '../primitives/Dialog.vue';
import Input from '../primitives/Input.vue';
import Select from '../primitives/Select.vue';
import ActionError from '../parts/ActionError.vue';
import ConfirmDialog from '../parts/ConfirmDialog.vue';
import { describeSort } from './leadColumns';

const columns = defineModel<readonly string[]>('columns', { required: true });
const sort = defineModel<string>('sort', { required: true });
const props = defineProps<{ campaignId: string; tableId?: string | null }>();

const presets = useLeadPresets(() => props.campaignId, () => props.tableId);
const active = ref('');
const naming = ref(false);
const name = ref('');
const deleting = ref(false);

watch(naming, (open) => {
  if (open) name.value = active.value;
});

const activePreset = computed(() => presets.presets.value.find((preset) => preset.name === active.value) ?? null);
const options = computed(() =>
  presets.presets.value.map((preset) => ({ value: preset.name, label: preset.sort ? `${preset.name} (${describeSort(preset.sort)})` : preset.name })),
);
const chosen = computed({ get: () => active.value, set: apply });

watch(
  () => [props.campaignId, props.tableId],
  () => {
    active.value = '';
  },
);

watch([columns, sort], () => {
  const preset = activePreset.value;
  if (!preset) return;
  const sameColumns = preset.columns.length === columns.value.length && preset.columns.every((id, index) => columns.value[index] === id);
  if (!sameColumns || (preset.sort !== undefined && preset.sort !== sort.value)) active.value = '';
});

function apply(chosen: string) {
  active.value = chosen;
  const preset = presets.presets.value.find((p) => p.name === chosen);
  if (!preset) return;
  columns.value = [...preset.columns];
  if (preset.sort !== undefined) sort.value = preset.sort;
}

function save() {
  const trimmed = name.value.trim();
  if (!trimmed) return;
  presets.save({ name: trimmed, columns: columns.value, sort: sort.value }).then(
    () => {
      active.value = trimmed;
      naming.value = false;
    },
    () => undefined,
  );
}

function remove() {
  const preset = activePreset.value;
  if (!preset) return;
  presets.remove(preset).then(
    () => {
      active.value = '';
      deleting.value = false;
    },
    () => undefined,
  );
}
</script>

<template>
  <div class="flex items-center gap-2">
    <Select v-model="chosen" :options="options" :placeholder="options.length ? 'Presets…' : 'No presets yet'" size="sm" class="w-56" aria-label="Column preset" />
    <template v-if="presets.allowed.value">
      <Button size="sm" :disabled="!presets.ready.value" @click="naming = true">Save preset</Button>
      <Button size="sm" :disabled="!activePreset" :title="activePreset ? undefined : 'Choose a preset to delete it'" @click="deleting = true">Delete preset</Button>
    </template>
    <ActionError v-if="!naming && !deleting" :error="presets.saveError.value" />
    <Dialog v-model:open="naming" title="Save column preset" description="Saves the shown columns and the sort for everyone working on this campaign.">
      <form class="flex flex-col gap-3" @submit.prevent="save">
        <label class="flex flex-col gap-1 text-sm">
          <span>Name</span>
          <Input v-model="name" aria-label="Preset name" />
        </label>
        <ActionError :error="presets.saveError.value" variant="block" />
        <div class="flex justify-end gap-2">
          <Button :disabled="presets.saving.value" @click="naming = false">Cancel</Button>
          <Button type="submit" variant="primary" :disabled="!name.trim() || !presets.ready.value" :pending="presets.saving.value">Save</Button>
        </div>
      </form>
    </Dialog>
    <ConfirmDialog
      v-model:open="deleting"
      :title="`Delete the preset “${active}”?`"
      confirm-label="Delete"
      destructive
      :pending="presets.saving.value"
      @confirm="remove"
    >
      <ActionError :error="presets.saveError.value" variant="block" />
    </ConfirmDialog>
  </div>
</template>
