import { computed, ref, toValue, type MaybeRefOrGetter } from 'vue';
import type { CrmError } from '@crm/core';
import { enrollmentsOf, PASTED_SOURCE, useAction, useBulkAction, useView, type OtherCampaign } from '@crm/vue';
import { parseDomainList, type DomainList } from './domainList';

export type DomainStatus = 'new' | 'in_campaign' | 'known';

export interface CheckedDomain {
  readonly domain: string;
  readonly status: DomainStatus;
  readonly companyId: string | null;
  readonly otherCampaigns: readonly OtherCampaign[];
}

export interface DomainFailure {
  readonly domain: string;
  readonly error: CrmError;
}

export interface CheckCounts {
  readonly fresh: number;
  readonly known: number;
  readonly inCampaign: number;
}

const STATUS_ORDER: Readonly<Record<DomainStatus, number>> = { known: 0, in_campaign: 1, new: 2 };

export function countChecked(checked: readonly CheckedDomain[]): CheckCounts {
  return {
    fresh: checked.filter((d) => d.status === 'new').length,
    known: checked.filter((d) => d.status === 'known').length,
    inCampaign: checked.filter((d) => d.status === 'in_campaign').length,
  };
}

export interface AddOutcome {
  readonly added: number;
  readonly alreadyIn: number;
  readonly failed: readonly DomainFailure[];
}

export function checkDomains(
  domains: readonly string[],
  companies: readonly { readonly id: string; readonly domain: string | null }[],
  enrollments: ReadonlyMap<string, readonly OtherCampaign[]>,
  campaignId: string,
): CheckedDomain[] {
  return domains.map((domain) => {
    const company = companies.find((c) => c.domain === domain) ?? null;
    if (!company) return { domain, status: 'new', companyId: null, otherCampaigns: [] };
    const all = enrollments.get(company.id) ?? [];
    return {
      domain,
      status: all.some((e) => e.campaignId === campaignId) ? 'in_campaign' : 'known',
      companyId: company.id,
      otherCampaigns: all.filter((e) => e.campaignId !== campaignId),
    };
  });
}

const domainOf = (presences: unknown): string => {
  const first = Array.isArray(presences) ? (presences[0] as { url?: unknown } | undefined) : undefined;
  return typeof first?.url === 'string' ? first.url : '';
};

export function usePasteDomains(campaignId: MaybeRefOrGetter<string>) {
  const list = ref<DomainList | null>(null);
  const domains = computed(() => list.value?.domains ?? []);

  const companies = useView(
    'companies',
    () => ({ columns: ['id', 'domain'] as const, filters: [{ column: 'domain', op: 'in', value: domains.value }], count: null }),
    { enabled: () => domains.value.length > 0 },
  );
  const companyIds = computed(() => companies.rows.value.map((c) => c.id));
  const details = useView(
    'company_detail',
    () => ({ columns: ['id', 'enrollments'] as const, filters: [{ column: 'id', op: 'in', value: companyIds.value }], count: null }),
    { enabled: () => companyIds.value.length > 0 },
  );

  const ready = computed(() => domains.value.length > 0 && !companies.isLoading.value && !details.isLoading.value);
  const checked = computed<CheckedDomain[]>(() => {
    if (!ready.value) return [];
    const enrollments = new Map(details.rows.value.map((d) => [d.id, enrollmentsOf(d.enrollments)]));
    return checkDomains(domains.value, companies.rows.value, enrollments, toValue(campaignId)).sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
  });
  const leaveOutKnown = ref(false);
  const toAdd = computed(() => checked.value.filter((d) => d.status === 'new' || (d.status === 'known' && !leaveOutKnown.value)));
  const lastOutcome = ref<AddOutcome | null>(null);

  const create = useBulkAction('upsert_company');
  const enroll = useAction('enroll');
  const adding = ref(false);
  const addError = ref<CrmError | null>(null);

  async function add(): Promise<AddOutcome | null> {
    adding.value = true;
    addError.value = null;
    try {
      const known = toAdd.value.flatMap((d) => (d.companyId ? [d.companyId] : []));
      const fresh = toAdd.value.filter((d) => !d.companyId).map((d) => ({ p_values: { source: PASTED_SOURCE }, p_presences: [{ kind: 'domain', url: d.domain }] }));
      const created = fresh.length ? await create.run(fresh) : null;
      if (created?.stoppedBy) {
        addError.value = created.stoppedBy;
        return null;
      }
      const ids = [...(created?.succeeded.map((s) => s.result) ?? []), ...known];
      const enrolled = ids.length ? await enroll.run({ p_campaign_id: toValue(campaignId), p_company_ids: ids, p_source: PASTED_SOURCE }) : [];
      list.value = null;
      leaveOutKnown.value = false;
      lastOutcome.value = { added: enrolled.length, alreadyIn: ids.length - enrolled.length, failed: (created?.failed ?? []).map((f) => ({ domain: domainOf(f.args.p_presences), error: f.error })) };
      return lastOutcome.value;
    } catch {
      addError.value = enroll.error.value;
      return null;
    } finally {
      adding.value = false;
    }
  }

  return {
    list,
    check: (text: string) => {
      lastOutcome.value = null;
      list.value = parseDomainList(text);
    },
    clear: () => (list.value = null),
    checked,
    counts: computed(() => countChecked(checked.value)),
    leaveOutKnown,
    toAdd,
    lastOutcome,
    checking: computed(() => domains.value.length > 0 && !ready.value),
    checkError: computed(() => companies.error.value ?? details.error.value),
    add,
    adding,
    addedSoFar: create.processed,
    addError,
    allowed: computed(() => create.allowed.value && enroll.allowed.value),
  };
}
