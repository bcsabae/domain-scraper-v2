import { afterEach, describe, expect, it } from 'vitest';
import { browserWorkspaceMemory } from '../src';

describe('browserWorkspaceMemory', () => {
  afterEach(() => localStorage.clear());

  it('remembers the workspace per user and forgets it on request', () => {
    localStorage.setItem('crm.workspace', 'shared-from-before');
    const memory = browserWorkspaceMemory();
    expect(localStorage.getItem('crm.workspace')).toBeNull();
    memory.write('user-a', 'ws-1');
    memory.write('user-b', 'ws-2');
    expect([memory.read('user-a'), memory.read('user-b'), memory.read('user-c')]).toEqual(['ws-1', 'ws-2', null]);
    expect(localStorage.getItem('crm.workspace:user-a')).toBe('ws-1');
    memory.write('user-a', null);
    expect(memory.read('user-a')).toBeNull();
    expect(memory.read('user-b')).toBe('ws-2');
  });
});
