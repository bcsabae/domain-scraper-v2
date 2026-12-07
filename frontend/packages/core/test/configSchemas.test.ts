import { describe, expect, it } from 'vitest';
import { workspaceSettingsSchema } from '../src';
import { latestFunctionBody } from './migrations';

describe('workspace settings schema', () => {
  it('is the schema the server checks with', () => {
    const sql = latestFunctionBody('private.workspace_settings_schema');
    const json = /'([\s\S]*)'::json/.exec(sql)?.[1];
    expect(JSON.parse(json ?? 'null')).toEqual(workspaceSettingsSchema);
  });
});
