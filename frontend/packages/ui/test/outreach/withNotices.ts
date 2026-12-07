import { render, screen, within } from '@testing-library/vue';
import { defineComponent, h, type Component } from 'vue';
import { NoticeHost } from '../../src';

export function renderWithNotices(component: Component, props: Record<string, unknown>, crm: object) {
  const emitted: Record<string, unknown[][]> = {};
  const listeners = Object.fromEntries(
    ['onDone', 'onScheduled', 'onDrafted', 'onClosed'].map((name) => [name, (...args: unknown[]) => (emitted[name] ??= []).push(args)]),
  );
  const Host = defineComponent({ setup: () => () => h('div', [h(component, { ...props, ...listeners }), h(NoticeHost)]) });
  const result = render(Host, { global: { plugins: [crm as never] } });
  return { ...result, emitted };
}

export async function findNotice(text: string | RegExp) {
  const notice = (await screen.findByText(text)).closest('[role="status"], [role="alert"]') as HTMLElement;
  return { element: notice, action: (name: string) => within(notice).getByRole('button', { name }) };
}
