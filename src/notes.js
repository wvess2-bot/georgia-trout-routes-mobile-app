// Notes: angler's notes per trout stream, compiled from public web sources.

/**
 * @typedef {{title: string, url: string, year: number|null, opened: boolean}} NoteSource  opened: the page was read in full
 * @typedef {Object} StreamNote
 * @property {string[]} bullets
 * @property {boolean} quiet     a small creek that little has been written about
 * @property {NoteSource[]} sources  newest first
 * @property {string} compiled       the day the notes were compiled, "YYYY-MM-DD"
 */

/**
 * @param {any} data  the notes file: { compiled, notes: [{ name, basin, bullets, sources }] }
 * @returns {{for(name: string, basin: string): StreamNote|null}}
 */
export function createNotes(data) {
  /** @type {Map<string, StreamNote>} */
  const byStream = new Map();
  for (const n of data?.notes ?? []) {
    const bullets = (n.bullets ?? []).filter((/** @type {unknown} */ b) => typeof b === 'string' && b.trim());
    if (!n.name || !bullets.length) continue;
    const sources = (n.sources ?? [])
      .filter((/** @type {any} */ s) => typeof s?.url === 'string' && /^https?:\/\//i.test(s.url))
      .map((/** @type {any} */ s) => ({ title: String(s.title || s.url), url: s.url, year: typeof s.year === 'number' ? s.year : null, opened: s.opened === true }))
      .sort((/** @type {NoteSource} */ a, /** @type {NoteSource} */ b) => (b.year ?? 0) - (a.year ?? 0));
    byStream.set(`${n.name}|${n.basin}`, { bullets, quiet: n.quiet === true, sources, compiled: String(data.compiled ?? '') });
  }
  return { for: (name, basin) => byStream.get(`${name}|${basin}`) ?? null };
}
