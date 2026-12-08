import { nextTick } from 'vue';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_MAP_AREA, mapAreaLocation, useMapArea } from '../src';

describe('map area', () => {
  afterEach(() => localStorage.removeItem('test.area'));

  it('writes the location the way the Maps search expects it', () => {
    expect(mapAreaLocation({ lat: 47.6411421, lng: 19.0297377, zoom: 13.6 })).toBe('@47.6411421,19.0297377,14z');
  });

  it('starts from the default and remembers the last area', async () => {
    const area = useMapArea({ storageKey: 'test.area' });
    expect(area.value).toEqual(DEFAULT_MAP_AREA);
    area.value = { lat: 46.1, lng: 18.2, zoom: 11 };
    await nextTick();
    expect(useMapArea({ storageKey: 'test.area' }).value).toEqual({ lat: 46.1, lng: 18.2, zoom: 11 });
  });

  it('starts from the caller\'s fallback when nothing is stored', () => {
    expect(useMapArea({ storageKey: 'test.area', fallback: { lat: 1, lng: 2, zoom: 10 } }).value).toEqual({ lat: 1, lng: 2, zoom: 10 });
  });

  it('ignores a stored value it cannot use', () => {
    for (const raw of ['nope', '{"lat":"1","lng":2,"zoom":3}', '{"lat":95,"lng":2,"zoom":3}', '{"lat":1,"lng":2,"zoom":1}']) {
      localStorage.setItem('test.area', raw);
      expect(useMapArea({ storageKey: 'test.area' }).value).toEqual(DEFAULT_MAP_AREA);
    }
  });
});
