// Merges researched stream notes (one JSON file per batch) into data/stream-notes.json.
// Run with: node scripts/merge-notes.mjs <compiled-date> <batch.json>...
import { readFile, writeFile } from 'node:fs/promises';

const [compiled, ...files] = process.argv.slice(2);
const streams = JSON.parse(await readFile(new URL('../data/trout-streams.geojson', import.meta.url), 'utf8'));
const known = new Set(streams.features.map((/** @type {any} */ f) => `${f.properties.Name}|${f.properties.Basin}`));
// Small creeks the research found little written about: the quiet ones.
const QUIET = new Set(['Jasus Creek|Chattahoochee', 'Low Gap Creek|Chattahoochee', 'Frogtown Creek|Chattahoochee', 'Walnut Fork|Savannah', 'Hoods Creek|Savannah', 'Warwoman Creek|Savannah', 'Overflow Creek|Savannah', 'Holcomb Creek|Savannah', 'Helton Creek|Tennessee', 'Sea Creek|Tennessee', 'Mulky Creek|Tennessee', 'Stanley Creek|Tennessee', 'Turniptown Creek|Coosa', 'Montgomery Creek|Coosa', 'Mill Creek|Coosa']);
const notes = [];
for (const file of files) {
  for (const n of JSON.parse(await readFile(file, 'utf8'))) {
    if (!known.has(`${n.name}|${n.basin}`)) { console.log(`skipped, not a mapped trout stream: ${n.name} (${n.basin})`); continue; }
    const bullets = (n.bullets ?? []).map((/** @type {string} */ b) => String(b).trim()).filter(Boolean);
    if (!bullets.length) { console.log(`skipped, no notes: ${n.name}`); continue; }
    notes.push({ name: n.name, basin: n.basin, ...(QUIET.has(`${n.name}|${n.basin}`) ? { quiet: true } : {}), bullets, sources: (n.sources ?? []).map((/** @type {any} */ s) => ({ title: s.title, url: s.url, year: s.year ?? null, opened: s.opened === true })) });
  }
}
notes.sort((a, b) => a.name.localeCompare(b.name));
await writeFile(new URL('../data/stream-notes.json', import.meta.url), JSON.stringify({ compiled, notes }));
console.log(`${notes.length} streams with notes, ${notes.filter((n) => n.quiet).length} of ${QUIET.size} quiet creeks found`);
