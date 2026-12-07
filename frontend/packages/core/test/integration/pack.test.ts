import { afterAll, expect, it } from 'vitest';
import { fetchView } from '../../src';
import { Sandbox } from './stack';

const sandbox = new Sandbox();
afterAll(() => sandbox.cleanup());

it('installs the hu-webshop pack into a throwaway workspace', async () => {
  const owner = await sandbox.login();
  const workspace = sandbox.workspace('Pack check', owner);
  sandbox.installPack('hu-webshop', workspace, owner);
  const session = await sandbox.session(owner);
  const pipelines = await fetchView(session.client, { view: 'pipelines', columns: ['kind'] });
  expect(pipelines.rows.map((p) => p.kind).sort()).toContain('outreach');
});
