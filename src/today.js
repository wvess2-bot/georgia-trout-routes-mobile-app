// Where to fish today: ranks trout streams from what the app knows right now.

/**
 * @typedef {Object} Candidate
 * @property {string} name
 * @property {string} basin
 * @property {number} miles  straight-line distance from the angler
 * @property {{daysAgo: number, weekends: number}|null} stocked  the latest stocking, if DNR lists one
 * @property {import('./filters.js').Conditions} conditions
 * @property {'standard'|'special'|'delayed-harvest'} kind
 * @property {boolean} hasNotes
 * @property {number|null} rainInches  rain at the nearest rain gauge over the last three days
 */
/** @typedef {Candidate & {score: number, reasons: string[]}} Ranked */

const HEAVY_RAIN_IN = 1;
const days = (/** @type {number} */ n) => (n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`);
const weekends = (/** @type {number} */ n) => (n === 0 ? 'no weekend since' : n === 1 ? '1 weekend since' : `${n} weekends since`);

/** Georgia's delayed-harvest season runs 1 November to 14 May. @param {string} today "YYYY-MM-DD" */
export function delayedHarvestSeason(today) {
  const md = today.slice(5);
  return md >= '11-01' || md <= '05-14';
}

/**
 * @param {Candidate} c
 * @param {string} today
 * @returns {Ranked|null}  null when nothing speaks for the stream today
 */
function score(c, today) {
  if (c.conditions === 'warm') return null;
  let points = 0;
  let signal = false;
  /** @type {string[]} */
  const reasons = [];
  if (c.stocked && c.stocked.daysAgo <= 14) {
    points += 30 - c.stocked.daysAgo + (c.stocked.weekends === 0 ? 15 : c.stocked.weekends === 1 ? 5 : 0);
    reasons.push(`Stocked ${days(c.stocked.daysAgo)}, ${weekends(c.stocked.weekends)}`);
    signal = true;
  }
  if (c.kind === 'delayed-harvest' && delayedHarvestSeason(today)) {
    points += 20;
    reasons.push('Delayed harvest in season');
    signal = true;
  }
  if (c.conditions === 'good') { points += 30; reasons.push('Flow near normal'); signal = true; }
  else if (c.conditions === 'low') { points += 5; reasons.push('Flow below normal'); }
  else if (c.conditions === 'high') { reasons.push('Flow above normal'); }
  else if (c.rainInches !== null && c.rainInches >= HEAVY_RAIN_IN) {
    points -= 15;
    reasons.push(`${c.rainInches.toFixed(1)} in of rain in the last 3 days: may be high and muddy`);
  }
  if (!signal) return null;
  if (c.hasNotes) points += 3;
  return { ...c, score: points, reasons };
}

/**
 * @param {Candidate[]} candidates  one per stream piece
 * @param {{today: string, maxMiles: number}} opts
 * @returns {Ranked[]}  best first, one entry per stream
 */
export function rankStreams(candidates, { today, maxMiles }) {
  /** @type {Map<string, Ranked>} */
  const best = new Map();
  for (const c of candidates) {
    if (!c.name || c.miles > maxMiles) continue;
    const r = score(c, today);
    if (!r) continue;
    const key = `${c.name}|${c.basin}`;
    const had = best.get(key);
    if (!had || r.score > had.score || (r.score === had.score && r.miles < had.miles)) best.set(key, r);
  }
  return [...best.values()].sort((a, b) => b.score - a.score || a.miles - b.miles);
}
