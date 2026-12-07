import { asArray, asObject, asTexts, type Json, type JsonObject } from '@crm/core';
import { PRESETS_KEY } from '../campaign/campaignView';

export interface LeadPreset {
  readonly name: string;
  readonly columns: readonly string[];
  readonly sort?: string;
  readonly table?: string;
}

function asPreset(value: Json): LeadPreset | null {
  const entry = asObject(value);
  const name = typeof entry.name === 'string' ? entry.name.trim() : '';
  if (!name || !Array.isArray(entry.columns)) return null;
  return {
    name,
    columns: asTexts(entry.columns),
    ...(typeof entry.sort === 'string' ? { sort: entry.sort } : {}),
    ...(typeof entry.table === 'string' && entry.table ? { table: entry.table } : {}),
  };
}

export function presetList(value: Json | undefined): LeadPreset[] {
  return asArray(value).map(asPreset).filter((preset): preset is LeadPreset => preset !== null);
}

export function readPresets(view: Json | null | undefined): LeadPreset[] {
  return presetList(asObject(view)[PRESETS_KEY]);
}

export function presetsForTable(presets: readonly LeadPreset[], table: string | null | undefined): LeadPreset[] {
  const own = presets.filter((preset) => preset.table !== undefined && preset.table === table);
  const ownNames = new Set(own.map((preset) => preset.name));
  return presets.filter((preset) => own.includes(preset) || (preset.table === undefined && !ownNames.has(preset.name)));
}

function samePreset(preset: LeadPreset, name: string, table: string | undefined): boolean {
  return preset.name === name && preset.table === table;
}

function toJson(preset: LeadPreset): JsonObject {
  return {
    name: preset.name,
    columns: [...preset.columns],
    ...(preset.sort === undefined ? {} : { sort: preset.sort }),
    ...(preset.table === undefined ? {} : { table: preset.table }),
  };
}

export function withPreset(presets: Json | undefined, preset: LeadPreset): Json {
  const name = preset.name.trim();
  return [...presetList(presets).filter((p) => !samePreset(p, name, preset.table)), { ...preset, name }].map(toJson) as Json;
}

export function withoutPreset(presets: Json | undefined, name: string, table?: string): Json {
  return presetList(presets)
    .filter((p) => !samePreset(p, name, table))
    .map(toJson) as Json;
}
