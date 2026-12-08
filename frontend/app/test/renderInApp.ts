import { render } from '@testing-library/vue';
import type { Component } from 'vue';
import { createMemoryHistory } from 'vue-router';
import { createAppRouter } from '../src/router';
import { mockCrm, type RestHandler, type RpcHandler } from '../../packages/ui/test/mockCrm';

export async function renderInApp(component: Component, options: { path: string; rest?: RestHandler; rpc?: RpcHandler; props?: Record<string, unknown>; slots?: Record<string, string> }) {
  const api = await mockCrm('owner', options.rpc ?? (() => undefined), options.rest ?? {});
  const router = createAppRouter(createMemoryHistory());
  await router.push(options.path);
  const result = render(component, { props: options.props ?? {}, slots: options.slots ?? {}, global: { plugins: [api.crm, router] } });
  return { ...api, ...result, router };
}
