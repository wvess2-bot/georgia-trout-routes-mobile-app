// Stocking: turns Georgia DNR's Recently_Stocked_Streams layer into dated, tappable stocked stretches.

/**
 * @typedef {Object} StockedStretch
 * @property {string} name      DNR's name for the stocked stretch
 * @property {string} date      day it was last stocked, "YYYY-MM-DD"
 * @property {number} daysAgo
 * @property {number} weekends  weekends that have come since it was stocked
 * @property {'week'|'fortnight'|'older'} recency  last 7 days, 8 to 14 days, or longer ago
 * @property {{lat: number, lon: number}} center   a point on the stretch
 * @property {number[][][]} lines  its geometry as lines of [lon, lat]
 */

const DAY = 86_400_000;

/** @param {any} geometry @returns {number[][][]} */
function linesOf(geometry) {
  if (geometry?.type === 'LineString') return [geometry.coordinates];
  if (geometry?.type === 'MultiLineString') return geometry.coordinates;
  return [];
}

/**
 * How many weekends have come since a stocking: a rough measure of how hard the fish have been fished.
 * A weekend counts once its Saturday or Sunday falls after the stocking day, up to and including today.
 * @param {string} stockedOn  "YYYY-MM-DD"
 * @param {string} today      "YYYY-MM-DD"
 */
export function weekendsSince(stockedOn, today) {
  const end = Date.parse(`${today}T00:00:00Z`);
  const weekends = new Set();
  for (let t = Date.parse(`${stockedOn}T00:00:00Z`) + DAY; t <= end; t += DAY) {
    const weekday = new Date(t).getUTCDay();
    // Name each weekend by its Saturday.
    if (weekday === 6) weekends.add(t);
    else if (weekday === 0) weekends.add(t - DAY);
  }
  return weekends.size;
}

/**
 * @param {any} collection  the layer as GeoJSON
 * @param {Date} [now]
 * @returns {StockedStretch[]}  newest first
 */
export function parseStocked(collection, now = new Date()) {
  // DNR stamps each stocking at midday Eastern, so its UTC date is the stocking day.
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  /** @type {StockedStretch[]} */
  const out = [];
  for (const f of collection?.features ?? []) {
    const stamp = f.properties?.LastStock;
    const lines = linesOf(f.geometry).filter((l) => l.length > 0);
    if (typeof stamp !== 'number' || !lines.length) continue;
    const day = new Date(stamp);
    const daysAgo = Math.round((today - Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate())) / DAY);
    const longest = lines.reduce((a, b) => (b.length > a.length ? b : a));
    const [lon, lat] = longest[Math.floor(longest.length / 2)];
    out.push({
      name: String(f.properties.Name ?? '').trim() || 'Stocked stream',
      date: day.toISOString().slice(0, 10),
      daysAgo,
      weekends: weekendsSince(day.toISOString().slice(0, 10), new Date(today).toISOString().slice(0, 10)),
      recency: daysAgo <= 7 ? 'week' : daysAgo <= 14 ? 'fortnight' : 'older',
      center: { lat, lon },
      lines,
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
}

/**
 * Distance in metres from a point to a line segment, on a local flat approximation.
 * @param {{lat: number, lon: number}} p @param {number[]} a @param {number[]} b
 */
function metresToSegment(p, a, b) {
  const kx = 111_320 * Math.cos((p.lat * Math.PI) / 180);
  const ky = 110_540;
  const ax = (a[0] - p.lon) * kx, ay = (a[1] - p.lat) * ky;
  const bx = (b[0] - p.lon) * kx, by = (b[1] - p.lat) * ky;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/**
 * The stocked stretch a tapped spot is on, if any.
 * @param {{lat: number, lon: number}} point
 * @param {StockedStretch[]} stocked
 * @param {number} [withinMetres]
 * @returns {StockedStretch|null}
 */
export function stockedNear(point, stocked, withinMetres = 150) {
  /** @type {StockedStretch|null} */
  let best = null;
  let bestMetres = withinMetres;
  for (const s of stocked) {
    for (const line of s.lines) {
      for (let i = 0; i < line.length; i++) {
        const m = metresToSegment(point, line[i], line[Math.min(i + 1, line.length - 1)]);
        if (m <= bestMetres) { best = s; bestMetres = m; }
      }
    }
  }
  return best;
}
