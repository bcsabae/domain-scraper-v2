import { ref, watch } from 'vue';

export interface MapArea {
  readonly lat: number;
  readonly lng: number;
  readonly zoom: number;
}

export const MAP_MIN_ZOOM = 3;
export const MAP_MAX_ZOOM = 19;
export const DEFAULT_MAP_AREA: MapArea = { lat: 48, lng: 10, zoom: 4 };

export function mapAreaLocation(area: MapArea): string {
  return `@${area.lat.toFixed(7)},${area.lng.toFixed(7)},${Math.round(area.zoom)}z`;
}

function parseArea(raw: string | null | undefined): MapArea | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const { lat, lng, zoom } = value as Record<string, unknown>;
    if (typeof lat !== 'number' || typeof lng !== 'number' || typeof zoom !== 'number') return null;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || zoom < MAP_MIN_ZOOM || zoom > MAP_MAX_ZOOM) return null;
    return { lat, lng, zoom };
  } catch {
    return null;
  }
}

export function useMapArea(options: { readonly fallback?: MapArea; readonly storageKey?: string } = {}) {
  const storageKey = options.storageKey ?? 'crm.maps-area';
  const storage = globalThis.localStorage;
  const area = ref<MapArea>(parseArea(storage?.getItem(storageKey)) ?? options.fallback ?? DEFAULT_MAP_AREA);
  watch(area, (value) => storage?.setItem(storageKey, JSON.stringify(value)));
  return area;
}
