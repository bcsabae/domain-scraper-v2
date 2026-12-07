import type { ViewRow } from './api';
import type { CrmClient } from './client';

export type TimelineEvent = Omit<ViewRow<'timeline'>, 'actor_user_id'>;

export interface WorkspaceEvent {
  readonly type: string;
  readonly row: TimelineEvent;
}

export interface WorkspaceListener {
  readonly onEvent: (event: WorkspaceEvent) => void;
  readonly onResync: () => void;
  readonly onStatus?: (status: string) => void;
}

export function workspaceTopic(workspaceId: string): string {
  return `workspace:${workspaceId}`;
}

const closing = new WeakMap<CrmClient, Map<string, Promise<unknown>>>();

function closingFor(client: CrmClient): Map<string, Promise<unknown>> {
  let map = closing.get(client);
  if (!map) {
    map = new Map();
    closing.set(client, map);
  }
  return map;
}

export function subscribeToWorkspace(client: CrmClient, workspaceId: string, listener: WorkspaceListener): () => void {
  const topic = workspaceTopic(workspaceId);
  const pending = closingFor(client);
  let closed = false;
  let channel: ReturnType<CrmClient['supabase']['channel']> | null = null;

  const open = async () => {
    await pending.get(topic);
    await client.supabase.realtime.setAuth();
    if (closed) return;
    let joinedBefore = false;
    channel = client.supabase.channel(topic, { config: { private: true } });
    channel.on('broadcast', { event: '*' }, (message) => {
      if (closed) return;
      listener.onEvent({ type: message.event, row: message.payload as TimelineEvent });
    });
    channel.subscribe((status) => {
      if (closed) return;
      listener.onStatus?.(status);
      if (status !== 'SUBSCRIBED') return;
      if (joinedBefore) listener.onResync();
      joinedBefore = true;
    });
  };
  void open();

  return () => {
    closed = true;
    if (!channel) return;
    const removal = client.supabase.removeChannel(channel).finally(() => {
      if (pending.get(topic) === removal) pending.delete(topic);
    });
    pending.set(topic, removal);
  };
}
