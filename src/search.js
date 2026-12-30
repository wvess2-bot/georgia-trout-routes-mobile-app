// Search: looks up trout streams, public land, access points, gauges and pins by name.
import { landUnit } from './land.js';
import { distanceKm } from './gauges.js';
import { routeDetails } from './routes.js';

/**
 * @typedef {{south: number, west: number, north: number, east: number}} Bounds
 * @typedef {Object} SearchResult
 * @property {'stream'|'land'|'access'|'road'|'trail'|'gauge'|'pin'} kind
 * @property {string} title
 * @property {string} subtitle
 * @property {{lat: number, lon: number}} center  where to take the map
 * @property {Bounds} [bounds]                    the whole extent, for streams and land
 * @property {any} ref                            the underlying stream segment, access point, land unit, road or trail piece, gauge or pin
 */
/** @typedef {SearchResult & {text: string}} Entry */

const KIND_ORDER = { stream: 0, land: 1, access: 2, road: 3, trail: 4, gauge: 5, pin: 6 };
/** Segments of one name closer than this (in degrees) count as the same stream. */
const SAME_STREAM_GAP = 0.02;
const PIN_LABELS = { parking: 'Parking', access: 'Access point', 'good-water': 'Good water', hazard: 'Hazard', other: 'Other' };

/** @param {unknown} v */
const clean = (v) => (typeof v === 'string' ? v.trim() : '');
/** @param {string} s */
const fold = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** @param {any} geometry @returns {number[][]} every [lon, lat] in a geometry */
function points(geometry) {
  const c = geometry?.coordinates;
  switch (geometry?.type) {
    case 'Point': return [c];
    case 'LineString': return c;
    case 'MultiLineString': case 'Polygon': return c.flat();
    case 'MultiPolygon': return c.flat(2);
    default: return [];
  }
}
/** @param {number[][]} pts @returns {Bounds} */
function boundsOf(pts) {
  let south = Infinity, west = Infinity, north = -Infinity, east = -Infinity;
  for (const [x, y] of pts) {
    if (y < south) south = y; if (y > north) north = y;
    if (x < west) west = x; if (x > east) east = x;
  }
  return { south, west, north, east };
}
/** @param {Bounds} a @param {Bounds} b */
const union = (a, b) => ({ south: Math.min(a.south, b.south), west: Math.min(a.west, b.west), north: Math.max(a.north, b.north), east: Math.max(a.east, b.east) });
/** @param {Bounds} a @param {Bounds} b */
const close = (a, b) => a.west - b.east <= SAME_STREAM_GAP && b.west - a.east <= SAME_STREAM_GAP && a.south - b.north <= SAME_STREAM_GAP && b.south - a.north <= SAME_STREAM_GAP;
/** @param {Bounds} b */
const middle = (b) => ({ lat: (b.south + b.north) / 2, lon: (b.west + b.east) / 2 });

/** One entry per separate stream: same-named segments that sit together are joined. @param {any[]} features @returns {Entry[]} */
function streamEntries(features) {
  /** @type {Map<string, {bounds: Bounds, segments: any[]}[]>} */
  const byName = new Map();
  for (const f of features) {
    const name = clean(f.properties?.Name);
    const pts = points(f.geometry);
    if (!name || !pts.length) continue;
    const key = `${name}|${clean(f.properties.Basin)}`;
    const groups = byName.get(key) ?? [];
    byName.set(key, groups);
    let mine = { bounds: boundsOf(pts), segments: [f] };
    // Fold in every existing group this segment touches.
    for (let i = groups.length - 1; i >= 0; i--) {
      if (!close(groups[i].bounds, mine.bounds)) continue;
      mine = { bounds: union(groups[i].bounds, mine.bounds), segments: [...groups[i].segments, ...mine.segments] };
      groups.splice(i, 1);
    }
    groups.push(mine);
  }
  /** @type {Entry[]} */
  const out = [];
  for (const [key, groups] of byName) {
    const [name, basin] = key.split('|');
    for (const g of groups) {
      // Aim at a point that is on the water: the middle of the segment nearest the group's middle.
      const mid = middle(g.bounds);
      let ref = g.segments[0], center = mid, best = Infinity;
      for (const seg of g.segments) {
        const pts = points(seg.geometry);
        const [lon, lat] = pts[Math.floor(pts.length / 2)];
        const d = (lat - mid.lat) ** 2 + (lon - mid.lon) ** 2;
        if (d < best) { best = d; ref = seg; center = { lat, lon }; }
      }
      out.push({ kind: 'stream', title: name, subtitle: basin ? `Trout stream · ${basin} basin` : 'Trout stream', center, bounds: g.bounds, ref, text: fold(name) });
    }
  }
  return out;
}

/** @param {any[]} features @returns {Entry[]} */
function landEntries(features) {
  /** @type {Map<string, Entry>} */
  const byName = new Map();
  for (const f of features) {
    const pts = points(f.geometry);
    if (!pts.length) continue;
    const unit = landUnit(f.properties ?? {});
    const bounds = boundsOf(pts);
    const have = byName.get(unit.name);
    if (have?.bounds) {
      have.bounds = union(have.bounds, bounds);
      have.center = middle(have.bounds);
    } else {
      byName.set(unit.name, { kind: 'land', title: unit.name, subtitle: `Public land · ${unit.type}`, center: middle(bounds), bounds, ref: unit, text: fold(unit.name) });
    }
  }
  return [...byName.values()];
}

/** @param {any[]} features @returns {Entry[]} */
function accessEntries(features) {
  /** @type {Entry[]} */
  const out = [];
  for (const f of features) {
    const p = f.properties ?? {};
    const c = f.geometry?.coordinates;
    if (!c) continue;
    let title, subtitle, extra = '';
    if (p.kind === 'ramp') {
      title = clean(p.Name) || clean(p.Waterbody) || 'Boat ramp';
      subtitle = ['Boat ramp', clean(p.Waterbody), clean(p.County) && `${clean(p.County)} County`].filter(Boolean).join(' · ');
      extra = clean(p.Waterbody);
    } else if (p.kind === 'accessible') {
      title = clean(p.Location) || 'Accessible fishing site';
      subtitle = ['Accessible fishing site', clean(p.Type)].filter(Boolean).join(' · ');
    } else if (p.kind === 'forest-site') {
      title = clean(p.name) || 'Forest Service site';
      subtitle = `Forest Service ${(clean(p.type) || 'site').toLowerCase()}`;
    } else {
      const property = clean(p.PropName) ? landUnit({ NAME: p.PropName }).name : '';
      title = clean(p.Name) || (property ? `Parking · ${property}` : 'WMA parking');
      subtitle = ['WMA parking', clean(p.Name) && property].filter(Boolean).join(' · ');
      extra = property;
    }
    out.push({ kind: 'access', title, subtitle, center: { lat: c[1], lon: c[0] }, ref: f, text: fold(`${title} ${extra}`) });
  }
  return out;
}

/** One entry per forest road or trail, however many pieces it is mapped in. @param {any[]} features @returns {Entry[]} */
function routeEntries(features) {
  /** @type {Map<string, {entry: Entry, longest: number}>} */
  const byRoute = new Map();
  for (const f of features) {
    const pts = points(f.geometry);
    if (!pts.length) continue;
    const d = routeDetails(f.properties ?? {});
    const key = `${d.kind}|${d.closed}|${d.title}|${d.name}`;
    const bounds = boundsOf(pts);
    const [lon, lat] = pts[Math.floor(pts.length / 2)];
    const have = byRoute.get(key);
    if (have?.entry.bounds) {
      have.entry.bounds = union(have.entry.bounds, bounds);
      if (pts.length > have.longest) { have.longest = pts.length; have.entry.center = { lat, lon }; have.entry.ref = f; }
      continue;
    }
    const road = d.kind === 'road';
    const number = clean(road ? f.properties.id : f.properties.trail_no);
    byRoute.set(key, { longest: pts.length, entry: {
      kind: road ? 'road' : 'trail',
      title: road && d.name ? `${d.title} · ${d.name}` : d.title,
      subtitle: road ? ['Forest road', d.vehicleText].filter(Boolean).join(' · ')
        : [`${d.kind === 'water-trail' ? 'Water' : 'Forest'} trail ${number}`.trim(), d.uses.map((u) => u.use).join(', ')].filter(Boolean).join(' · '),
      center: { lat, lon }, bounds, ref: f,
      text: fold(road ? `forest road fs fsr ${number} ${d.name}` : `${d.title} trail ${number}`),
    } });
  }
  return [...byRoute.values()].map((r) => r.entry);
}

/**
 * @param {string} title @param {string} text @param {string} query @param {string[]} words
 * @returns {number|null} lower is better; null means no match
 */
function rank(title, text, query, words) {
  if (!words.every((w) => text.includes(w))) return null;
  const t = fold(title);
  // DNR names an unnamed tributary after the stream it joins ("Rock Creek Trib"); those go last.
  const tributary = / trib$/.test(t) && !/\btrib/.test(query) ? 10 : 0;
  if (t === query) return tributary;
  if (t.startsWith(query)) return tributary + 1;
  if (words.every((w) => ` ${text} `.includes(` ${w} `))) return tributary + 2;
  if (words.every((w) => ` ${text}`.includes(` ${w}`))) return tributary + 3;
  return tributary + 4;
}

/**
 * Builds a search over the app's data.
 * @param {{streams?: any[], land?: any[], access?: any[], routes?: any[], gauges?: {id: string, name: string, lat: number, lon: number}[], pins?: import('./pins.js').Pin[] | (() => import('./pins.js').Pin[])}} data
 *   pins may be a function, so pins added later are found too
 * @returns {(query: string, near?: {lat: number, lon: number}, perKind?: number) => SearchResult[]}  at most perKind results of each kind
 */
export function createSearch(data) {
  /** @type {Entry[]} */
  const fixed = [
    ...streamEntries(data.streams ?? []),
    ...landEntries(data.land ?? []),
    ...accessEntries(data.access ?? []),
    ...routeEntries(data.routes ?? []),
    ...(data.gauges ?? []).map((g) => /** @type {Entry} */ ({ kind: 'gauge', title: g.name, subtitle: 'USGS stream gauge', center: { lat: g.lat, lon: g.lon }, ref: g, text: fold(g.name) })),
  ];
  const pinEntries = () => (typeof data.pins === 'function' ? data.pins() : data.pins ?? [])
    .map((p) => /** @type {Entry} */ ({ kind: 'pin', title: p.note || PIN_LABELS[p.type], subtitle: `My pin · ${PIN_LABELS[p.type]}`, center: { lat: p.lat, lon: p.lon }, ref: p, text: fold(`${p.note} ${PIN_LABELS[p.type]}`) }));

  return (query, near, perKind = 12) => {
    const q = fold(query);
    if (q.length < 2) return [];
    const words = q.split(' ');
    /** @type {{entry: Entry, rank: number, km: number}[]} */
    const hits = [];
    for (const entry of [...fixed, ...pinEntries()]) {
      const r = rank(entry.title, entry.text, q, words);
      if (r !== null) hits.push({ entry, rank: r, km: near ? distanceKm(near, entry.center) : 0 });
    }
    hits.sort((a, b) => KIND_ORDER[a.entry.kind] - KIND_ORDER[b.entry.kind] || a.rank - b.rank || a.km - b.km || a.entry.title.localeCompare(b.entry.title));
    /** @type {Record<string, number>} */
    const shown = {};
    /** @type {SearchResult[]} */
    const results = [];
    for (const { entry } of hits) {
      shown[entry.kind] = (shown[entry.kind] ?? 0) + 1;
      if (shown[entry.kind] > perKind) continue;
      const { text, ...result } = entry;
      results.push(result);
    }
    return results;
  };
}
