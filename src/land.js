// Public land lookup: which public unit (if any) contains a point.

/**
 * @typedef {Object} LandUnit
 * @property {string} name
 * @property {string} manager
 * @property {string} type
 * @property {string|null} link
 */
/** @typedef {number[][]} Ring  GeoJSON ring: [lon, lat] pairs */

const ACRONYMS = new Set(['WMA', 'SP', 'PFA', 'NA', 'HS', 'VPA', 'WRD', 'DNR', 'USFS', 'II', 'III']);

/** @param {string} s */
function tidyName(s) {
  if (s !== s.toUpperCase()) return s;
  return s.split(' ').map((w) => (ACRONYMS.has(w) ? w : w.charAt(0) + w.slice(1).toLowerCase())).join(' ');
}

/**
 * Describes a land feature from DNR's DNR_Lands or National_Forest layer.
 * @param {Record<string, any>} props
 * @returns {LandUnit}
 */
export function landUnit(props) {
  const manager = String(props.MANAGING_A ?? '').trim();
  const isForest = /forest service/i.test(manager);
  const raw = String(props.NAME ?? '').trim();
  const name = isForest && raw && !/forest/i.test(raw) ? `${raw} National Forest` : tidyName(raw) || 'Public land';
  return {
    name,
    manager: manager || 'Unknown',
    type: isForest ? 'National Forest' : String(props.Type ?? '').trim() || 'Public land',
    link: props.Link ? String(props.Link).trim() : null,
  };
}

/** @param {number} lon @param {number} lat @param {Ring} ring */
function inRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** @param {number} lon @param {number} lat @param {Ring[]} polygon  outer ring then holes */
function inPolygon(lon, lat, polygon) {
  if (!polygon.length || !inRing(lon, lat, polygon[0])) return false;
  for (let i = 1; i < polygon.length; i++) if (inRing(lon, lat, polygon[i])) return false;
  return true;
}

/**
 * @param {{features: any[]}} collection  land polygons (Polygon or MultiPolygon)
 * @returns {{at: (point: {lat: number, lon: number}) => LandUnit|null}}
 */
export function createLandIndex(collection) {
  /** @type {{polygons: Ring[][], west: number, south: number, east: number, north: number, props: Record<string, any>}[]} */
  const units = [];
  for (const f of collection?.features ?? []) {
    const g = f.geometry;
    if (!g) continue;
    /** @type {Ring[][]} */
    const polygons = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
    for (const poly of polygons) for (const [x, y] of poly[0] ?? []) {
      if (x < west) west = x; if (x > east) east = x;
      if (y < south) south = y; if (y > north) north = y;
    }
    units.push({ polygons, west, south, east, north, props: f.properties ?? {} });
  }
  return {
    at({ lat, lon }) {
      for (const u of units) {
        if (lon < u.west || lon > u.east || lat < u.south || lat > u.north) continue;
        for (const poly of u.polygons) if (inPolygon(lon, lat, poly)) return landUnit(u.props);
      }
      return null;
    },
  };
}
