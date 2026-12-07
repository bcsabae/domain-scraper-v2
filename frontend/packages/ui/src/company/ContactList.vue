<script setup lang="ts">
import { ref } from 'vue';
import { useAction, useView } from '@crm/vue';
import Badge from '../primitives/Badge.vue';
import Button from '../primitives/Button.vue';
import ActionButton from '../parts/ActionButton.vue';
import StateView from '../parts/StateView.vue';
import ContactForm from './ContactForm.vue';

const props = defineProps<{ companyId: string | null | undefined }>();

const contacts = useView(
  'contacts',
  () => ({
    columns: ['id', 'full_name', 'role', 'email', 'phone_e164', 'email_status', 'is_primary', 'kind'] as const,
    filters: [
      { column: 'company_id', op: 'eq', value: props.companyId },
      { column: 'archived_at', op: 'is', value: null },
    ],
    order: [{ column: 'is_primary', ascending: false, nullsFirst: false }, { column: 'created_at' }],
    count: null,
  }),
  { enabled: () => !!props.companyId },
);
const canEdit = useAction('upsert_contact').allowed;
const editing = ref<string | null>(null);
const adding = ref(false);
</script>

<template>
  <section class="flex flex-col gap-2" aria-label="Contacts">
    <header class="flex items-center justify-between">
      <h3 class="text-sm font-semibold">Contacts</h3>
      <Button v-if="canEdit && companyId && !adding" size="sm" @click="adding = true">Add contact</Button>
    </header>
    <ContactForm v-if="adding && companyId" :company-id="companyId" @saved="adding = false" @cancel="adding = false" />
    <StateView :loading="contacts.isLoading.value" :error="contacts.error.value" :empty="contacts.rows.value.length === 0" empty-text="No contacts yet." @retry="contacts.refetch()">
      <ul class="flex flex-col divide-y divide-border rounded-md border border-border">
        <li v-for="contact in contacts.rows.value" :key="contact.id" class="flex flex-col gap-2 px-3 py-2 text-sm">
          <ContactForm
            v-if="editing === contact.id && companyId"
            :company-id="companyId"
            :contact-id="contact.id"
            :initial="{ full_name: contact.full_name ?? '', role: contact.role ?? '', email: contact.email ?? '', phone_e164: contact.phone_e164 ?? '' }"
            @saved="editing = null"
            @cancel="editing = null"
          />
          <div v-else class="flex items-start justify-between gap-3">
            <div class="flex min-w-0 flex-col">
              <span class="flex flex-wrap items-center gap-1.5">
                <span class="font-medium">{{ contact.full_name ?? contact.email ?? contact.phone_e164 ?? '—' }}</span>
                <Badge v-if="contact.is_primary" tone="success">Primary</Badge>
                <Badge v-if="contact.email_status === 'bounced'" tone="danger">Bounced</Badge>
              </span>
              <span class="text-xs text-muted-foreground">{{ [contact.role, contact.full_name ? contact.email : null, contact.phone_e164].filter(Boolean).join(' · ') }}</span>
            </div>
            <span class="flex shrink-0 items-center gap-1">
              <ActionButton
                v-if="!contact.is_primary && companyId"
                action="set_primary_contact"
                :args="{ p_company_id: companyId, p_contact_id: contact.id }"
                size="sm"
              >Make primary</ActionButton>
              <Button v-if="canEdit" size="sm" variant="ghost" @click="editing = contact.id">Edit</Button>
            </span>
          </div>
        </li>
      </ul>
    </StateView>
  </section>
</template>
