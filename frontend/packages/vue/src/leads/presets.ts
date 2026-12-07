import type { Json } from '@crm/core';

export interface LeadPreset {
  readonly name: string;
  readonly columns: readonly string[];
  readonly sort?: string;
}

type JsonObject = { [key: string]: Json | undefined };

function asObject(value: Json | null | undefined): JsonObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function asPreset(value: Json | undefined): LeadPreset | null {
  const entry = asObject(value ?? null);
  const name = typeof entry.name === 'string' ? entry.name.trim() : '';
  if (!name || !Array.isArray(entry.columns)) return null;
  const columns = entry.columns.filter((c): c is string => typeof c === 'string');
  return typeof entry.sort === 'string' ? { name, columns, sort: entry.sort } : { name, columns };
}

export function readPresets(view: Json | null | undefined): LeadPreset[] {
  const presets = asObject(view).presets;
  if (!Array.isArray(presets)) return [];
  return presets.map(asPreset).filter((preset): preset is LeadPreset => preset !== null);
}

function toJson(preset: LeadPreset): JsonObject {
  return preset.sort === undefined
    ? { name: preset.name, columns: [...preset.columns] }
    : { name: preset.name, columns: [...preset.columns], sort: preset.sort };
}

function withPresets(view: Json | null | undefined, presets: readonly LeadPreset[]): JsonObject {
  return { ...asObject(view), presets: presets.map(toJson) };
}

export function withPreset(view: Json | null | undefined, preset: LeadPreset): JsonObject {
  const name = preset.name.trim();
  const others = readPresets(view).filter((p) => p.name !== name);
  return withPresets(view, [...others, { ...preset, name }]);
}

export function withoutPreset(view: Json | null | undefined, name: string): JsonObject {
  return withPresets(view, readPresets(view).filter((p) => p.name !== name));
}
