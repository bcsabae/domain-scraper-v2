import { UNREMOVABLE_WORKSPACE_SETTINGS, type Json } from '@crm/core';

type Settings = { [key: string]: Json | undefined };

const isObject = (value: Json | null | undefined): value is Settings => typeof value === 'object' && value !== null && !Array.isArray(value);

export function workspaceSettingsChange(before: Json | null | undefined, after: Json): Record<string, Json> {
  const next: Settings = isObject(after) ? after : {};
  const removed = Object.keys(isObject(before) ? before : {}).filter((key) => !(key in next) && !UNREMOVABLE_WORKSPACE_SETTINGS.includes(key));
  return { ...(next as Record<string, Json>), ...Object.fromEntries(removed.map((key) => [key, null])) };
}
