import { render } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';
import { usePagedView, useView } from '@crm/vue';
import { mockCrm } from './mockCrm';

const rows = { companies: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }] };

describe('useView when the query changes', () => {
  it('never shows the previous record while the next one loads', async () => {
    const { crm } = await mockCrm('member', undefined, async ({ url }) => {
      if (!url.pathname.endsWith('/companies')) return undefined;
      const wanted = url.searchParams.get('id')?.slice(3);
      if (wanted === 'b') await new Promise((resolve) => setTimeout(resolve, 50));
      return { status: 200, body: rows.companies.filter((c) => c.id === wanted) };
    });
    const id = ref('a');
    const Host = defineComponent({
      setup() {
        const view = useView('companies', () => ({ columns: ['id', 'name'], filters: [{ column: 'id', op: 'eq', value: id.value }] }));
        return () => h('span', view.rows.value.map((r) => r.name).join(','));
      },
    });
    const { findByText, container } = render(Host, { global: { plugins: [crm] } });
    await findByText('Alpha');
    id.value = 'b';
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(container.textContent).not.toContain('Alpha');
    await findByText('Beta');
  });

  it('keeps the previous page while the next page of the same list loads', async () => {
    const { crm } = await mockCrm('member', undefined, rows);
    const seen: string[][] = [];
    let paged!: ReturnType<typeof usePagedView<'companies', 'id' | 'name'>>;
    const Host = defineComponent({
      setup() {
        paged = usePagedView('companies', { columns: ['id', 'name'] }, { pageSize: 1 });
        return () => {
          seen.push(paged.rows.value.map((r) => r.name ?? ''));
          return h('span', paged.rows.value.map((r) => r.name).join(',') || 'empty');
        };
      },
    });
    const { findByText } = render(Host, { global: { plugins: [crm] } });
    await findByText(/Alpha|Beta/);
    seen.length = 0;
    paged.goTo(1);
    await nextTick();
    expect(seen.every((names) => names.length > 0)).toBe(true);
  });
});
