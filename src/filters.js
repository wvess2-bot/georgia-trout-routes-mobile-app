// Filters: decides which trout streams to pick out on the map.
import { flowStatus, distanceKm } from './gauges.js';

/** Trout are stressed in water this warm or warmer. */
const TOO_WARM_F = 68;

/** @typedef {'good'|'low'|'high'|'warm'|'unknown'} Conditions */
/** @typedef {'stocked7'|'stocked14'|'fresh'|'good'|'quiet'|'notes'|'special'|'dh'} FilterId */
/**
 * @typedef {Object} StreamFacts
 * @property {'week'|'fortnight'|'older'|null} stocked  how recently DNR stocked it, if it is in the stocked layer
 * @property {number|null} weekends  weekends since that stocking
 * @property {Conditions} conditions
 * @property {boolean} hasNotes
 * @property {boolean} quiet  a small creek that little has been written about
 * @property {'standard'|'special'|'delayed-harvest'} kind
 * @property {number} [miles]  straight-line miles from the angler
 */

/** @type {{id: FilterId, label: string}[]} */
export const FILTERS = [
  { id: 'stocked7', label: 'Stocked in last 7 days' },
  { id: 'stocked14', label: 'Stocked in last 14 days' },
  { id: 'fresh', label: 'Stocked, no weekend since' },
  { id: 'good', label: 'Good conditions now' },
  { id: 'quiet', label: 'Little-known creeks' },
  { id: 'notes', label: 'Has angler notes' },
  { id: 'special', label: 'Special regulations' },
  { id: 'dh', label: 'Delayed harvest' },
];

/**
 * Whether a stream is likely fishing well now, from the gauge that speaks for it.
 * Good means flow in the normal range for the date and water below 68 F where the gauge reports it.
 * @param {{relation: string, flowCfs: number|null|undefined, normals: [number, number, number]|undefined, waterTempF: number|null|undefined}|null} gauge
 * @returns {Conditions}
 */
export function conditions(gauge) {
  if (!gauge || (gauge.relation !== 'same-stream' && gauge.relation !== 'same-basin')) return 'unknown';
  const flow = flowStatus(gauge.flowCfs, gauge.normals);
  if (flow === 'unknown') return 'unknown';
  if (typeof gauge.waterTempF === 'number' && gauge.waterTempF >= TOO_WARM_F) return 'warm';
  return flow === 'near' ? 'good' : flow === 'below' ? 'low' : 'high';
}

/**
 * @param {FilterId[]} chosen  every one must hold
 * @param {StreamFacts} s
 * @param {number} [maxMiles]  0 for any distance
 */
export function matches(chosen, s, maxMiles = 0) {
  if (maxMiles && (s.miles ?? 0) > maxMiles) return false;
  return chosen.every((id) => {
    switch (id) {
      case 'stocked7': return s.stocked === 'week';
      case 'stocked14': return s.stocked === 'week' || s.stocked === 'fortnight';
      case 'fresh': return (s.stocked === 'week' || s.stocked === 'fortnight') && s.weekends === 0;
      case 'good': return s.conditions === 'good';
      case 'quiet': return s.quiet;
      case 'notes': return s.hasNotes;
      case 'special': return s.kind !== 'standard';
      case 'dh': return s.kind === 'delayed-harvest';
      default: return true;
    }
  });
}

/**
 * The matching streams as a list: one line per named stream (its nearest piece), nearest first.
 * The first `pins` get a number, which is also the number on their map pin.
 * @template {{name: string, basin: string, mid: {lat: number, lon: number}}} P
 * @param {P[]} pieces  every matching stream piece
 * @param {{lat: number, lon: number}} from
 * @param {number} [pins]
 * @returns {{piece: P, miles: number, number: number|null}[]}
 */
export function listMatches(pieces, from, pins = 20) {
  /** @type {Map<string, {piece: P, miles: number}>} */
  const nearest = new Map();
  for (const piece of pieces) {
    if (!piece.name) continue;
    const miles = distanceKm(from, piece.mid) / 1.609344;
    const key = `${piece.name}|${piece.basin}`;
    const best = nearest.get(key);
    if (!best || miles < best.miles) nearest.set(key, { piece, miles });
  }
  return [...nearest.values()].sort((a, b) => a.miles - b.miles).map((m, i) => ({ ...m, number: i < pins ? i + 1 : null }));
}
