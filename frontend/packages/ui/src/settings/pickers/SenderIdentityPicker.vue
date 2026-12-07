<script setup lang="ts">
import { computed } from 'vue';
import { useSenderIdentities } from '@crm/vue';
import SelectInput from '../parts/SelectInput.vue';

defineOptions({ inheritAttrs: false });
const model = defineModel<string>({ required: true });
defineProps<{ invalid?: boolean }>();

const identities = useSenderIdentities();
const options = computed(() =>
  identities.rows.value.map((identity) => ({
    value: identity.id,
    label: `${identity.display_name ? `${identity.display_name} <${identity.email}>` : identity.email}${identity.connected ? '' : ' (not connected)'}`,
  })),
);
const chosen = computed(() => identities.rows.value.find((identity) => identity.id === model.value) ?? null);
const warning = computed(() => {
  if (!chosen.value) return null;
  if (!chosen.value.connected) return 'This mailbox is not connected yet, so nothing can be sent from it.';
  if (!chosen.value.display_name) return 'This sender has no display name, so templates using {{sender_name}} cannot be drafted.';
  return null;
});
</script>

<template>
  <div class="flex flex-col gap-1">
    <SelectInput
      v-model="model"
      :options="options"
      :invalid="invalid"
      :placeholder="identities.isLoading.value ? 'Loading senders…' : options.length ? 'Choose a sender…' : 'No senders yet'"
      v-bind="$attrs"
    />
    <span v-if="warning" class="text-xs text-muted-foreground">{{ warning }}</span>
  </div>
</template>
