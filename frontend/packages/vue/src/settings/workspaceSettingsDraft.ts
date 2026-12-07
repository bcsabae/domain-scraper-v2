import { asObject, UNREMOVABLE_WORKSPACE_SETTINGS, type Json } from '@crm/core';

export function workspaceSettingsChange(before: Json | null | undefined, after: Json): Record<string, Json> {
  const next = asObject(after);
  const removed = Object.keys(asObject(before)).filter((key) => !(key in next) && !UNREMOVABLE_WORKSPACE_SETTINGS.includes(key));
  return { ...(next as Record<string, Json>), ...Object.fromEntries(removed.map((key) => [key, null])) };
}
