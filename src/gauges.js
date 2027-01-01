// Gauges: turns USGS Water Data API responses into gauge readings, normals, trend and flow status.

/**
 * @typedef {Object} GaugeReading
 * @property {string} id            e.g. "USGS-02330450"
 * @property {number} lat
 * @property {number} lon
 * @property {number|null} flowCfs
 * @property {number|null} heightFt
 * @property {number|null} waterTempF
 * @property {string|null} time     time of the flow reading (or the newest reading if no flow)
 */
/** @typedef {[number, number, number]} Normals  25th, 50th and 75th percentile flow for a date */
/** @typedef {'below'|'near'|'above'|'unknown'} FlowStatus */

const FLOW = '00060';
const HEIGHT = '00065';
const WATER_TEMP = '00010';

/** @param {unknown} v @returns {number|null} */
function num(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
/** @param {number} n */
const round1 = (n) => Math.round(n * 10) / 10;

/**
 * @param {any} collection  a latest-continuous FeatureCollection
 * @returns {Map<string, GaugeReading>}
 */
export function parseLatest(collection) {
  /** @type {Map<string, GaugeReading>} */
  const out = new Map();
  for (const f of collection?.features ?? []) {
    const p = f.properties ?? {};
    const id = p.monitoring_location_id;
    const coords = f.geometry?.coordinates;
    if (!id || !coords) continue;
    let r = out.get(id);
    if (!r) {
      r = { id, lat: coords[1], lon: coords[0], flowCfs: null, heightFt: null, waterTempF: null, time: null };
      out.set(id, r);
    }
    const value = num(p.value);
    if (value === null) continue;
    if (p.parameter_code === FLOW) { r.flowCfs = value; r.time = p.time; }
    else if (p.parameter_code === HEIGHT) { r.heightFt = value; r.time ??= p.time; }
    else if (p.parameter_code === WATER_TEMP) { r.waterTempF = round1(value * 9 / 5 + 32); r.time ??= p.time; }
  }
  return out;
}

/**
 * @param {any} response  an observationNormals response for one gauge
 * @returns {Record<string, Normals>}  keyed by "MM-DD"
 */
export function parseNormals(response) {
  /** @type {Record<string, Normals>} */
  const out = {};
  for (const feature of response?.features ?? []) {
    for (const series of feature.properties?.data ?? []) {
      if (series.parameter_code !== FLOW) continue;
      for (const v of series.values ?? []) {
        if (v.computation !== 'percentile' || v.time_of_year_type !== 'day_of_year') continue;
        /** @param {string} p */
        const at = (p) => num(v.values?.[v.percentiles?.indexOf(p)]);
        const p25 = at('25'), p50 = at('50'), p75 = at('75');
        if (p25 !== null && p50 !== null && p75 !== null) out[v.time_of_year] = [p25, p50, p75];
      }
    }
  }
  return out;
}

/**
 * @param {number|null|undefined} flowCfs
 * @param {Normals|null|undefined} normals
 * @returns {FlowStatus}
 */
export function flowStatus(flowCfs, normals) {
  if (flowCfs === null || flowCfs === undefined || !normals) return 'unknown';
  if (flowCfs < normals[0]) return 'below';
  if (flowCfs > normals[2]) return 'above';
  return 'near';
}

/**
 * @param {any} collection  a daily-values FeatureCollection
 * @returns {{date: string, flowCfs: number}[]}  oldest first
 */
export function parseTrend(collection) {
  const out = [];
  for (const f of collection?.features ?? []) {
    const flowCfs = num(f.properties?.value);
    if (flowCfs !== null && f.properties?.time) out.push({ date: String(f.properties.time).slice(0, 10), flowCfs });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The points drawn on a gauge's flow chart: the last seven daily averages, then the latest reading.
 * @param {{date: string, flowCfs: number}[]} trend  oldest first
 * @param {number|null} current  the latest reading, if any
 * @returns {{date: string|null, flowCfs: number}[]}  date is null for the latest reading
 */
export function trendPoints(trend, current) {
  /** @type {{date: string|null, flowCfs: number}[]} */
  const points = trend.slice(-7).map((t) => ({ date: t.date, flowCfs: t.flowCfs }));
  if (current !== null) points.push({ date: null, flowCfs: current });
  return points;
}

/**
 * Great-circle distance in km.
 * @param {{lat: number, lon: number}} a
 * @param {{lat: number, lon: number}} b
 */
export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/**
 * @template {{lat: number, lon: number}} G
 * @param {{lat: number, lon: number}} point
 * @param {Iterable<G>} gauges
 * @param {number} [maxKm]
 * @returns {{gauge: G, km: number}|null}
 */
export function nearestGauge(point, gauges, maxKm = 25) {
  /** @type {{gauge: G, km: number}|null} */
  let best = null;
  for (const gauge of gauges) {
    const km = distanceKm(point, gauge);
    if (km <= maxKm && (!best || km < best.km)) best = { gauge, km };
  }
  return best;
}

/** USGS hydrologic units for the river basins Georgia DNR files trout streams under, most specific first. */
const BASIN_UNITS = /** @type {const} */ ([
  ['030601', 'Savannah'], ['0313000', (/** @type {string} */ huc) => (Number(huc[7]) <= 4 ? 'Chattahoochee' : 'Flint')], ['03130011', 'Chattahoochee'],
  ['0315010', (/** @type {string} */ huc) => (Number(huc[7]) <= 7 ? 'Coosa' : 'Tallapoosa')], ['031501', 'Tallapoosa'], ['06', 'Tennessee'],
]);

/**
 * The river basin a USGS hydrologic unit belongs to, in the names DNR uses for trout streams.
 * @param {string|undefined|null} huc  eight-digit hydrologic unit code
 * @returns {string|null}
 */
export function basinOfHuc(huc) {
  if (typeof huc !== 'string' || huc.length < 8) return null;
  for (const [prefix, basin] of BASIN_UNITS) {
    if (huc.startsWith(prefix)) return typeof basin === 'string' ? basin : basin(huc);
  }
  return null;
}

/** "Tallulah River" and "TALLULAH R AT TERRORA" both become "tallulah r". @param {string} name */
const streamKey = (name) => name.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\b(river|creek|branch|fork)\b/g, (w) => w[0]).replace(/\s+/g, ' ').trim();

/**
 * The gauge that best speaks for a stream: one on the stream itself, else the nearest in its
 * river basin, else the nearest of all.
 * @template {{lat: number, lon: number, name: string, huc?: string|null}} G
 * @param {{lat: number, lon: number}} point
 * @param {{name: string, basin: string}} stream
 * @param {G[]} gauges
 * @param {number} [maxKm]
 * @returns {{gauge: G, km: number, relation: 'same-stream'|'same-basin'|'other-basin'|'unknown'}|null}
 */
export function streamGauge(point, stream, gauges, maxKm = 25) {
  const key = streamKey(stream.name);
  /** @type {{gauge: G, km: number, relation: 'same-stream'|'same-basin'|'other-basin'|'unknown', order: number}|null} */
  let best = null;
  for (const gauge of gauges) {
    const km = distanceKm(point, gauge);
    if (km > maxKm) continue;
    const basin = basinOfHuc(gauge.huc);
    const sameBasin = basin !== null && basin === stream.basin;
    const relation = !basin ? 'unknown' : !sameBasin ? 'other-basin' : key && `${streamKey(gauge.name)} `.startsWith(`${key} `) ? 'same-stream' : 'same-basin';
    const order = relation === 'same-stream' ? 0 : relation === 'same-basin' ? 1 : 2;
    if (!best || order < best.order || (order === best.order && km < best.km)) best = { gauge, km, relation, order };
  }
  if (!best) return null;
  const { order, ...result } = best;
  return result;
}

/**
 * True when a gauge has posted nothing in the `days` before readings were last fetched.
 * Measured from the fetch, not from now, so saved readings do not all go silent while offline.
 * @param {GaugeReading|undefined} reading
 * @param {number|null} fetchedAt  when readings were last fetched, ms; null if never
 * @param {number} [days]
 */
export function gaugeSilent(reading, fetchedAt, days = 14) {
  if (fetchedAt === null) return false;
  if (!reading?.time) return true;
  return Date.parse(reading.time) < fetchedAt - days * 86_400_000;
}
