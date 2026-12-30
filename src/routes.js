// Routes: describes US Forest Service roads and trails in plain words.

/**
 * @typedef {Object} RouteDetails
 * @property {'road'|'trail'|'water-trail'} kind
 * @property {string} title       "Forest Road 44", or the trail's name
 * @property {string} name        the road's name, or "Trail 97"
 * @property {boolean} closed      a road closed to motor vehicles
 * @property {'passenger'|'high-clearance'|null} vehicle  what an open road is kept up for
 * @property {string|null} vehicleText
 * @property {string|null} surface  Paved, Gravel, Dirt or Water
 * @property {number|null} miles    length of this piece
 * @property {{use: string, season: string}[]} uses  who a trail is managed for, and when
 */

const KEEP_UPPER = new Set(['OHV', 'ATV', 'ORV', 'FDR', 'FS', 'NF', 'II', 'III']);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TRAIL_USES = /** @type {const} */ ([
  ['hiker_pedestrian_managed', 'Hiking'], ['pack_saddle_managed', 'Horses'], ['bicycle_managed', 'Bicycles'],
  ['motorcycle_managed', 'Motorcycles'], ['atv_managed', 'ATVs'], ['fourwd_managed', '4WD vehicles'],
]);

/** @param {unknown} v */
const clean = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');

/** "MOATES KNOB OHV TRAIL" becomes "Moates Knob OHV Trail". @param {string} name */
function tidy(name) {
  return name.split(' ').map((w) => (/\d/.test(w) || KEEP_UPPER.has(w) ? w : w.charAt(0) + w.slice(1).toLowerCase())).join(' ');
}

/** @param {string} raw */
function surface(raw) {
  const s = raw.toUpperCase();
  if (/^(AC|BST|PCC)\b|ASPHALT|CONCRETE|BITUMINOUS/.test(s)) return 'Paved';
  if (/^AGG\b|AGGREGATE|GRAVEL|LOOSE/.test(s)) return 'Gravel';
  if (/NATIVE/.test(s)) return 'Dirt';
  if (/WATER/.test(s)) return 'Water';
  return null;
}

/** "03/16-01/02" becomes "Mar 16 to Jan 2". @param {string} range */
function season(range) {
  if (range === '01/01-12/31') return 'all year';
  const m = range.match(/^(\d\d)\/(\d\d)-(\d\d)\/(\d\d)$/);
  if (!m || !MONTHS[+m[1] - 1] || !MONTHS[+m[3] - 1]) return range;
  return `${MONTHS[+m[1] - 1]} ${+m[2]} to ${MONTHS[+m[3] - 1]} ${+m[4]}`;
}

/**
 * @param {Record<string, any>} props  a road or trail record from the snapshot
 * @returns {RouteDetails}
 */
export function routeDetails(props) {
  const miles = typeof props.gis_miles === 'number' ? Math.round(props.gis_miles * 10) / 10 : null;
  if (props.kind === 'road') {
    const level = parseInt(clean(props.oper_maint_level), 10);
    const closed = props.closed === true;
    const vehicle = closed ? null : level >= 3 ? 'passenger' : level === 2 ? 'high-clearance' : null;
    return {
      kind: 'road',
      title: clean(props.id) ? `Forest Road ${clean(props.id)}` : 'Forest road',
      name: tidy(clean(props.name)),
      closed,
      vehicle,
      vehicleText: closed ? 'Closed to motor vehicles' : vehicle === 'passenger' ? 'Suitable for passenger cars' : vehicle === 'high-clearance' ? 'High-clearance vehicles only' : null,
      surface: surface(clean(props.surface_type)),
      miles,
      uses: [],
    };
  }
  const number = clean(props.trail_no);
  return {
    kind: clean(props.trail_type).toUpperCase() === 'WATER' ? 'water-trail' : 'trail',
    title: tidy(clean(props.trail_name)) || (number ? `Trail ${number}` : 'Trail'),
    name: number ? `Trail ${number}` : '',
    closed: false,
    vehicle: null,
    vehicleText: null,
    surface: surface(clean(props.trail_surface)),
    miles,
    uses: TRAIL_USES.flatMap(([field, use]) => (/^\d\d\/\d\d-\d\d\/\d\d$/.test(clean(props[field])) ? [{ use, season: season(clean(props[field])) }] : [])),
  };
}

/**
 * Thins a line, keeping its shape to within a tolerance (Douglas-Peucker).
 * @param {number[][]} line  points as [lon, lat]
 * @param {number} tolerance  in degrees
 * @returns {number[][]}
 */
export function simplify(line, tolerance) {
  if (line.length < 3) return line;
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  /** @type {[number, number][]} */
  const spans = [[0, line.length - 1]];
  while (spans.length) {
    const [a, b] = /** @type {[number, number]} */ (spans.pop());
    const [ax, ay] = line[a], [bx, by] = line[b];
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    let far = -1, farDist = tolerance * tolerance;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = line[i];
      const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
      const d = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2;
      if (d > farDist) { far = i; farDist = d; }
    }
    if (far > 0) { keep[far] = 1; spans.push([a, far], [far, b]); }
  }
  return line.filter((_, i) => keep[i]);
}
