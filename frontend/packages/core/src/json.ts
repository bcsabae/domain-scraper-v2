import type { Json } from './api';

export type JsonObject = { readonly [key: string]: Json | undefined };

export function isJsonObject(value: Json | null | undefined): value is JsonObject {
  return value !== null && value !== undefined && typeof value === 'object' && !Array.isArray(value);
}

export function asObject(value: Json | null | undefined): JsonObject {
  return isJsonObject(value) ? value : {};
}

export function asArray(value: Json | null | undefined): readonly Json[] {
  return Array.isArray(value) ? value : [];
}

export function asText(value: Json | null | undefined): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

export function asTexts(value: Json | null | undefined): string[] {
  return asArray(value).filter((item): item is string => typeof item === 'string');
}

export function isWebUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}
