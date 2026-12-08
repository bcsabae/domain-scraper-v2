import { fireEvent, render, screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { defineComponent, h } from 'vue';
import { createMemoryHistory } from 'vue-router';
import { useRowLink } from '../src/layout/useRowLink';
import { createAppRouter } from '../src/router';

const Row = defineComponent({
  setup() {
    const open = useRowLink({ name: 'campaign-new' });
    return () => h('div', { 'data-testid': 'row', onClick: open }, [h('span', 'name'), h('input', { type: 'checkbox', 'aria-label': 'Select' }), h('select', { 'aria-label': 'Stage' })]);
  },
});

async function renderRow() {
  const router = createAppRouter(createMemoryHistory());
  await router.push('/campaigns');
  render(Row, { global: { plugins: [router] } });
  return router;
}

describe('row link', () => {
  it('opens the target when the row itself is clicked', async () => {
    const router = await renderRow();
    await fireEvent.click(screen.getByText('name'));
    await expect.poll(() => router.currentRoute.value.name).toBe('campaign-new');
  });

  it('leaves clicks on controls inside the row alone', async () => {
    const router = await renderRow();
    await fireEvent.click(screen.getByLabelText('Select'));
    await fireEvent.click(screen.getByLabelText('Stage'));
    expect(router.currentRoute.value.name).toBe('campaigns');
  });
});
