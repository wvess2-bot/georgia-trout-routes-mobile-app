// Map views: three ways of colouring the same map.

/** @typedef {'rules'|'conditions'|'access'} ViewId */

/** @type {{id: ViewId, label: string}[]} */
export const VIEWS = [
  { id: 'rules', label: 'Rules' },
  { id: 'conditions', label: 'Conditions' },
  { id: 'access', label: 'Access' },
];
/** @type {ViewId} */
export const DEFAULT_VIEW = 'conditions';

const RULE_COLORS = { standard: '#0a67c2', special: '#d9480f', 'delayed-harvest': '#8e24aa' };
export const CONDITION_COLORS = { good: '#1e7b34', low: '#b45309', high: '#b45309', warm: '#b91c1c', unknown: '#6b7771' };

/**
 * How a stream line is drawn in a view.
 * @param {ViewId} view
 * @param {'standard'|'special'|'delayed-harvest'} kind
 * @param {import('./filters.js').Conditions} conditions
 * @returns {{color: string, weightScale: number}}
 */
export function streamLook(view, kind, conditions) {
  if (view === 'conditions') return { color: CONDITION_COLORS[conditions] ?? CONDITION_COLORS.unknown, weightScale: 1 };
  if (view === 'access') return { color: RULE_COLORS.standard, weightScale: 0.7 };
  return { color: RULE_COLORS[kind] ?? RULE_COLORS.standard, weightScale: 1 };
}

const ACCESS_SHOWS = new Set(['roads', 'closedRoads', 'trails', 'land', 'access']);
const ACCESS_HIDES = new Set(['gauges', 'stocked']);

/**
 * Whether a layer is drawn: the access view shows everything about getting to the water
 * and hides gauges and stocking; the other views follow the chosen layers.
 * @param {ViewId} view
 * @param {string} id
 * @param {Record<string, any>} prefs
 */
export function layerOn(view, id, prefs) {
  if (view === 'access') {
    if (ACCESS_SHOWS.has(id)) return true;
    if (ACCESS_HIDES.has(id)) return false;
  }
  return !!prefs[id];
}
