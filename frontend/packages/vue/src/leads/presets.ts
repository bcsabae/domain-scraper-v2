import { asArray, asObject, asTexts, type Json, type JsonObject } from '@crm/core';
import { PRESETS_KEY } from '../campaign/campaignView';

export interface LeadPreset {
  readonly name: string;
  readonly columns: readonly string[];
  readonly sort?: string;
}

function asPreset(value: Json): LeadPreset | null {
  const entry = asObject(value);
  const name = typeof entry.name === 'string' ? entry.name.trim() : '';
  if (!name || !Array.isArray(entry.columns)) return null;
  const columns = asTexts(entry.columns);
  return typeof entry.sort === 'string' ? { name, columns, sort: entry.sort } : { name, columns };
}

export function presetList(value: Json | undefined): LeadPreset[] {
  return asArray(value).map(asPreset).filter((preset): preset is LeadPreset => preset !== null);
}

export function readPresets(view: Json | null | undefined): LeadPreset[] {
  return presetList(asObject(view)[PRESETS_KEY]);
}

function toJson(preset: LeadPreset): JsonObject {
  return preset.sort === undefined
    ? { name: preset.name, columns: [...preset.columns] }
    : { name: preset.name, columns: [...preset.columns], sort: preset.sort };
}

export function withPreset(presets: Json | undefined, preset: LeadPreset): Json {
  const name = preset.name.trim();
  return [...presetList(presets).filter((p) => p.name !== name), { ...preset, name }].map(toJson) as Json;
}

export function withoutPreset(presets: Json | undefined, name: string): Json {
  return presetList(presets).filter((p) => p.name !== name).map(toJson) as Json;
}
