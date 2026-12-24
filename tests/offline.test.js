import { describe, it, expect } from 'vitest';
import { tilesFor, planArea, createAreaStore, TILE_BYTES, AREA_CAP_BYTES } from '../src/offline.js';

function memoryStorage() {
  /** @type {Map<string, string>} */
  const m = new Map();
  return {
    getItem: (/** @type {string} */ k) => m.get(k) ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => void m.set(k, v),
    removeItem: (/** @type {string} */ k) => void m.delete(k),
  };
}

const world = { south: -85, west: -179.9, north: 85, east: 179.9 };

describe('tiles for an area', () => {
  it('covers the whole world with 1, 4 and 16 tiles at zooms 0, 1 and 2', () => {
    expect(tilesFor(world, 0, 0)).toEqual([{ z: 0, x: 0, y: 0 }]);
    expect(tilesFor(world, 1, 1)).toHaveLength(4);
    expect(tilesFor(world, 0, 2)).toHaveLength(1 + 4 + 16);
  });

  it('puts the north-west quarter of the world in tile 0/0 at zoom 1', () => {
    expect(tilesFor({ south: 10, west: -100, north: 60, east: -10 }, 1, 1)).toEqual([{ z: 1, x: 0, y: 0 }]);
  });

  it('finds the standard web-map tile for a point in north Georgia', () => {
    // Helen, GA (34.70, -83.73) sits in tile 10/273/406 of the standard web-map grid.
    const p = { south: 34.7, west: -83.73, north: 34.7, east: -83.73 };
    expect(tilesFor(p, 10, 10)).toEqual([{ z: 10, x: 273, y: 406 }]);
  });
});

describe('planning a save', () => {
  // About 2.4 x 2.4 km around Helen.
  const small = { south: 34.69, west: -83.74, north: 34.712, east: -83.714 };

  it('saves from the current zoom up to zoom 16 when that fits', () => {
    const plan = planArea(small, 13);
    expect(plan.ok).toBe(true);
    expect(plan.minZoom).toBe(13);
    expect(plan.maxZoom).toBe(16);
    expect(plan.bytes).toBeLessThanOrEqual(AREA_CAP_BYTES);
  });

  it('drops detail levels to stay under the cap on a bigger area', () => {
    const big = { south: 34.4, west: -84.4, north: 35.0, east: -83.4 };
    const plan = planArea(big, 10);
    expect(plan.ok).toBe(true);
    expect(plan.maxZoom).toBeLessThan(16);
    expect(plan.bytes).toBeLessThanOrEqual(AREA_CAP_BYTES);
    // The next level of detail would have gone over the cap.
    expect(tilesFor(big, 10, plan.maxZoom + 1).length * TILE_BYTES).toBeGreaterThan(AREA_CAP_BYTES);
  });

  it('refuses an area too big to save usefully', () => {
    const georgia = { south: 30.3, west: -85.7, north: 35.05, east: -80.7 };
    const plan = planArea(georgia, 7);
    expect(plan.ok).toBe(false);
    expect(plan.tiles).toEqual([]);
  });
});

describe('saved areas', () => {
  const bounds = { south: 34.69, west: -83.74, north: 34.712, east: -83.714 };
  const helen = { name: 'Helen', bounds, basemap: 'topo', minZoom: 13, maxZoom: 16, tileCount: 40, bytes: 1_200_000 };

  it('lists finished saves newest first and forgets a deleted one', () => {
    const areas = createAreaStore(memoryStorage());
    const a = areas.begin(helen, new Date('2026-12-01T00:00:00Z'));
    const b = areas.begin({ ...helen, name: 'Upper Toccoa' }, new Date('2026-12-20T00:00:00Z'));
    areas.finish(a.id, 1000);
    areas.finish(b.id, 2000);
    expect(areas.list().map((x) => x.name)).toEqual(['Upper Toccoa', 'Helen']);
    expect(a.cacheName).not.toBe(b.cacheName);
    areas.remove(a.id);
    expect(areas.list().map((x) => x.name)).toEqual(['Upper Toccoa']);
  });

  it('does not list a save whose download never finished, but can find it to clean up', () => {
    const storage = memoryStorage();
    const interrupted = createAreaStore(storage).begin(helen);
    const afterRestart = createAreaStore(storage);
    expect(afterRestart.list()).toEqual([]);
    expect(afterRestart.unfinished().map((a) => a.cacheName)).toEqual([interrupted.cacheName]);
  });

  it('records the real size and the basemap of a finished save', () => {
    const areas = createAreaStore(memoryStorage());
    const a = areas.begin(helen);
    areas.finish(a.id, 987_654);
    expect(areas.list()[0]).toMatchObject({ name: 'Helen', bytes: 987_654, basemap: 'topo' });
    expect(areas.unfinished()).toEqual([]);
  });
});
