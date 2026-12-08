import { render, screen, waitFor } from '@testing-library/vue';
import { defineComponent, h, nextTick, ref } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapArea } from '@crm/vue';

const fake = vi.hoisted(() => {
  const state = {
    center: { lat: 0, lng: 0 },
    zoom: 0,
    handlers: new Map<string, () => void>(),
    created: 0,
    removed: 0,
    views: [] as Array<{ center: [number, number]; zoom: number }>,
  };
  const wrap = (lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180;
  const map = {
    setView(center: [number, number], zoom: number) {
      state.views.push({ center, zoom });
      state.center = { lat: center[0], lng: center[1] };
      state.zoom = zoom;
      return map;
    },
    getCenter: () => ({ ...state.center, wrap: () => ({ lat: state.center.lat, lng: wrap(state.center.lng) }) }),
    getZoom: () => state.zoom,
    on(event: string, handler: () => void) {
      state.handlers.set(event, handler);
      return map;
    },
    remove() {
      state.removed += 1;
    },
  };
  return { state, map };
});

vi.mock('leaflet', () => {
  return {
    default: {
      map: () => {
        fake.state.created += 1;
        return fake.map;
      },
      tileLayer: () => ({ addTo: () => undefined }),
    },
  };
});

const { default: MapAreaPicker } = await import('../../src/outreach/MapAreaPicker.vue');

function host(start: MapArea) {
  const area = ref<MapArea>(start);
  const Host = defineComponent(() => () => h(MapAreaPicker, { modelValue: area.value, 'onUpdate:modelValue': (next: MapArea) => (area.value = next) }));
  return { area, Host };
}

describe('MapAreaPicker', () => {
  beforeEach(() => {
    Object.assign(fake.state, { center: { lat: 0, lng: 0 }, zoom: 0, created: 0, removed: 0, views: [] });
    fake.state.handlers.clear();
  });

  it('opens on the area it is given and reports where the map was moved, longitude wrapped', async () => {
    const { area, Host } = host({ lat: 47.5, lng: 19, zoom: 13 });
    render(Host);
    await waitFor(() => expect(fake.state.created).toBe(1));
    expect(fake.state.views[0]).toEqual({ center: [47.5, 19], zoom: 13 });
    fake.state.center = { lat: 46, lng: 380 };
    fake.state.zoom = 9;
    fake.state.handlers.get('moveend')?.();
    await nextTick();
    expect(area.value).toEqual({ lat: 46, lng: 20, zoom: 9 });
    expect(screen.getByTestId('map-area').textContent?.trim()).toBe('46.00000, 20.00000 · zoom 9');
  });

  it('moves the map when the area is changed from outside', async () => {
    const { area, Host } = host({ lat: 47.5, lng: 19, zoom: 13 });
    render(Host);
    await waitFor(() => expect(fake.state.created).toBe(1));
    area.value = { lat: 40, lng: 10, zoom: 8 };
    await nextTick();
    expect(fake.state.views.at(-1)).toEqual({ center: [40, 10], zoom: 8 });
  });

  it('removes the map when it goes away, and never builds one after that', async () => {
    const first = host({ lat: 1, lng: 2, zoom: 5 });
    const mounted = render(first.Host);
    await waitFor(() => expect(fake.state.created).toBe(1));
    mounted.unmount();
    expect(fake.state.removed).toBe(1);

    const second = host({ lat: 1, lng: 2, zoom: 5 });
    render(second.Host).unmount();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.state.created).toBe(1);
  });
});
