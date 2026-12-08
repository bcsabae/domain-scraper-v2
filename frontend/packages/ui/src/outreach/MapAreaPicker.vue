<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { Map as LeafletMap } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MAP_MAX_ZOOM, MAP_MIN_ZOOM, type MapArea } from '@crm/vue';

const area = defineModel<MapArea>({ required: true });

const el = ref<HTMLElement | null>(null);
const failed = ref(false);
let map: LeafletMap | null = null;
let unmounted = false;

const showsArea = (shown: LeafletMap, wanted: MapArea) => {
  const center = shown.getCenter().wrap();
  return center.lat === wanted.lat && center.lng === wanted.lng && shown.getZoom() === wanted.zoom;
};

onMounted(async () => {
  try {
    const { default: L } = await import('leaflet');
    if (unmounted || !el.value) return;
    const created = L.map(el.value, { minZoom: MAP_MIN_ZOOM, maxZoom: MAP_MAX_ZOOM }).setView([area.value.lat, area.value.lng], area.value.zoom);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: MAP_MAX_ZOOM,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(created);
    created.on('moveend', () => {
      const center = created.getCenter().wrap();
      area.value = { lat: center.lat, lng: center.lng, zoom: created.getZoom() };
    });
    map = created;
  } catch {
    failed.value = true;
  }
});

watch(area, (wanted) => {
  if (map && !showsArea(map, wanted)) map.setView([wanted.lat, wanted.lng], wanted.zoom);
});

onBeforeUnmount(() => {
  unmounted = true;
  map?.remove();
  map = null;
});
</script>

<template>
  <div class="flex flex-col gap-1">
    <div class="relative isolate overflow-hidden rounded-md border border-border">
      <div ref="el" class="h-96 w-full bg-muted" role="application" aria-label="Search area map" />
      <p class="pointer-events-none absolute bottom-1 left-1 z-[1000] rounded bg-surface/85 px-2 py-0.5 font-mono text-xs text-muted-foreground" data-testid="map-area">
        {{ area.lat.toFixed(5) }}, {{ area.lng.toFixed(5) }} · zoom {{ Math.round(area.zoom) }}
      </p>
    </div>
    <p v-if="failed" class="text-sm text-danger" role="alert">The map could not load. Searching still uses the area shown above.</p>
  </div>
</template>
