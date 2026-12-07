import { render, waitFor } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { defineComponent, h } from 'vue';
import { useAction, useCrmQuery } from '@crm/vue';
import { mockCrm } from './mockCrm';

describe('useCrmQuery', () => {
  it('runs a custom read in the chosen workspace and refreshes it when an action changes a listed view', async () => {
    const { crm } = await mockCrm('member', () => ({ body: 'company-1' }));
    const seen: (string | null)[] = [];
    let other = 0;
    let action!: ReturnType<typeof useAction<'upsert_company'>>;
    const Host = defineComponent({
      setup() {
        const custom = useCrmQuery({
          key: ['company-count'],
          fn: async ({ workspaceId }) => {
            seen.push(workspaceId);
            return seen.length;
          },
          invalidatedBy: ['companies'],
        });
        useCrmQuery({ key: ['inbox-count'], fn: async () => ++other, invalidatedBy: ['inbox'] });
        action = useAction('upsert_company');
        return () => h('span', String(custom.data.value ?? 'none'));
      },
    });
    const { findByText } = render(Host, { global: { plugins: [crm] } });
    await findByText('1');
    expect(seen).toEqual(['ws-1']);
    await action.run({ p_values: { name: 'New Kft.' } });
    await findByText('2');
    await waitFor(() => expect(other).toBe(1));
  });

  it('turns a failure into a CrmError', async () => {
    const { crm } = await mockCrm('member');
    let query!: ReturnType<typeof useCrmQuery<number>>;
    const Host = defineComponent({
      setup() {
        query = useCrmQuery<number>({ key: ['broken'], fn: async () => Promise.reject({ code: '42501', message: 'forbidden' }), invalidatedBy: [] });
        return () => h('span');
      },
    });
    render(Host, { global: { plugins: [crm] } });
    await waitFor(() => expect(query.error.value?.userMessage).toBe('Your role is not allowed to do this.'));
  });
});
