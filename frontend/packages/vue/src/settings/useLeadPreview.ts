import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import type { Json } from '@crm/core';
import { useRow } from '../useView';
import { leadPlaceholderValues } from './placeholders';

export function useLeadPreview(enrollmentId: MaybeRefOrGetter<string | null | undefined>) {
  const lead = useRow('campaign_board', enrollmentId);
  const company = useRow('companies', () => lead.row.value?.company_id ?? null);
  const contact = useRow('contacts', () => lead.row.value?.contact_id ?? null);
  const campaign = useRow('campaigns', () => lead.row.value?.campaign_id ?? null);
  const sender = useRow('sender_identities', () => campaign.row.value?.sender_identity_id ?? null);
  const parts = [lead, company, contact, campaign, sender];
  const values = computed<Record<string, Json | undefined>>(() =>
    toValue(enrollmentId) && lead.row.value
      ? leadPlaceholderValues({
          company: company.row.value,
          crawlStatus: lead.row.value.crawl_status,
          contact: contact.row.value,
          enrollmentAttributes: lead.row.value.attributes,
          sender: sender.row.value,
        })
      : {},
  );
  return {
    lead: lead.row,
    values,
    isLoading: computed(() => parts.some((part) => part.isLoading.value)),
    error: computed(() => parts.map((part) => part.error.value).find((error) => error) ?? null),
  };
}
