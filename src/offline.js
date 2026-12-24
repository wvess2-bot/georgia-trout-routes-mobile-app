// Offline areas: which basemap tiles a screen area needs, whether it fits the cap, and what is saved.

/**
 * @typedef {{south: number, west: number, north: number, east: number}} Bounds
 * @typedef {{z: number, x: number, y: number}} Tile
 * @typedef {Object} SavedArea
 * @property {string} id
 * @property {string} name
 * @property {Bounds} bounds
 * @property {number} minZoom
 * @property {number} maxZoom
 * @property {number} tileCount
 * @property {number} bytes
 * @property {string} date
 * @property {string} cacheName  where this area's tiles are kept
 * @property {string} basemap    which basemap's tiles were saved
 * @property {boolean} [pending] true while its tiles are still downloading
 */

/** Typical size of one USGS topo tile, used to estimate a save before downloading. */
export const TILE_BYTES = 30_000;
export const AREA_CAP_BYTES = 60_000_000;
export const MAX_SAVE_ZOOM = 16;
/** A save must reach at least this much detail to be worth having on the stream. */
export const MIN_USEFUL_ZOOM = 13;

const MAX_LAT = 85.0511;

/** @param {number} lon @param {number} z */
function tileX(lon, z) {
  const n = 2 ** z;
  return Math.min(n - 1, Math.max(0, Math.floor(((lon + 180) / 360) * n)));
}
/** @param {number} lat @param {number} z */
function tileY(lat, z) {
  const n = 2 ** z;
  const rad = (Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180;
  return Math.min(n - 1, Math.max(0, Math.floor(((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n)));
}

/** @param {Bounds} b @param {number} z */
function countAt(b, z) {
  return (tileX(b.east, z) - tileX(b.west, z) + 1) * (tileY(b.south, z) - tileY(b.north, z) + 1);
}

/**
 * @param {Bounds} bounds
 * @param {number} minZoom
 * @param {number} maxZoom
 * @returns {Tile[]}
 */
export function tilesFor(bounds, minZoom, maxZoom) {
  const tiles = [];
  for (let z = minZoom; z <= maxZoom; z++) {
    const x0 = tileX(bounds.west, z), x1 = tileX(bounds.east, z);
    const y0 = tileY(bounds.north, z), y1 = tileY(bounds.south, z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push({ z, x, y });
  }
  return tiles;
}

/**
 * Plans a save of the area on screen: from the current zoom up to as much detail as fits the cap.
 * @param {Bounds} bounds
 * @param {number} currentZoom
 * @returns {{ok: boolean, minZoom: number, maxZoom: number, tiles: Tile[], bytes: number}}
 */
export function planArea(bounds, currentZoom) {
  const minZoom = Math.min(Math.max(0, Math.floor(currentZoom)), MAX_SAVE_ZOOM);
  let count = 0;
  let maxZoom = minZoom - 1;
  for (let z = minZoom; z <= MAX_SAVE_ZOOM; z++) {
    const next = count + countAt(bounds, z);
    if (next * TILE_BYTES > AREA_CAP_BYTES) break;
    count = next;
    maxZoom = z;
  }
  if (maxZoom < Math.min(MIN_USEFUL_ZOOM, MAX_SAVE_ZOOM) || maxZoom < minZoom) {
    return { ok: false, minZoom, maxZoom: minZoom, tiles: [], bytes: 0 };
  }
  const tiles = tilesFor(bounds, minZoom, maxZoom);
  return { ok: true, minZoom, maxZoom, tiles, bytes: tiles.length * TILE_BYTES };
}

const KEY = 'ga-trout-areas';

/** @param {{getItem(k: string): string|null, setItem(k: string, v: string): void}} storage */
export function createAreaStore(storage) {
  /** @returns {SavedArea[]} */
  function load() {
    try {
      const parsed = JSON.parse(storage.getItem(KEY) ?? '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  /** @param {SavedArea[]} areas */
  const save = (areas) => storage.setItem(KEY, JSON.stringify(areas));
  return {
    /** @returns {SavedArea[]} finished saves, newest first */
    list: () => load().filter((a) => !a.pending).sort((a, b) => b.date.localeCompare(a.date)),
    /** @returns {SavedArea[]} saves that were started but never finished */
    unfinished: () => load().filter((a) => a.pending),
    /**
     * Starts a save. It is not listed until finish() is called.
     * @param {Omit<SavedArea, 'id'|'date'|'cacheName'|'pending'>} area
     * @param {Date} [now]
     * @returns {SavedArea}
     */
    begin(area, now = new Date()) {
      const id = `${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const saved = { ...area, id, date: now.toISOString(), cacheName: `ga-trout-area-${id}`, pending: true };
      save([...load(), saved]);
      return saved;
    },
    /** @param {string} id */
    remove(id) {
      save(load().filter((a) => a.id !== id));
    },
    /** Marks a save complete. @param {string} id @param {number} bytes  the downloaded size */
    finish(id, bytes) {
      save(load().map((a) => {
        if (a.id !== id) return a;
        const { pending, ...done } = a;
        return { ...done, bytes };
      }));
    },
  };
}
