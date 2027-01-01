// Map shell: Leaflet wiring and panels. Logic lives in the other modules.
import { streamDetails } from './streams.js';
import { parseLatest, parseNormals, parseTrend, flowStatus, streamGauge, basinOfHuc, trendPoints, gaugeSilent } from './gauges.js';
import { createLandIndex } from './land.js';
import { createPinStore, PIN_TYPES } from './pins.js';
import { planArea, createAreaStore } from './offline.js';
import { parseStocked, stockedNear } from './stocking.js';
import { createSearch } from './search.js';
import { routeDetails } from './routes.js';
import { createNotes } from './notes.js';
import { FILTERS, conditions, matches, listMatches } from './filters.js';
import { parseRain, rainNear, forecastUrl, parseForecast } from './weather.js';
import { rankStreams } from './today.js';
import { BASEMAPS } from './basemaps.js';
import { VIEWS, DEFAULT_VIEW, CONDITION_COLORS, streamLook, layerOn } from './views.js';

const USGS = 'https://api.waterdata.usgs.gov';
const GEORGIA_BBOX = '-85.7,30.3,-80.7,35.1';
const REGULATIONS_URL = 'https://www.eregulations.com/georgia/fishing/trout-fishing/';
const STATUS_WORDS = { below: 'Below normal', near: 'Near normal', above: 'Above normal', unknown: 'Normal range unknown' };
const READINGS_MAX_AGE_MS = 15 * 60 * 1000;
const STOCKED_URL = 'https://services6.arcgis.com/9QlSLDqa0P1cHLhu/arcgis/rest/services/Recently_Stocked_Streams/FeatureServer/0/query?where=1%3D1&outFields=Name,LastStock&f=geojson&geometryPrecision=5';
const STOCKED_MAX_AGE_MS = 3 * 60 * 60 * 1000;
// Daily rain totals at USGS rain gauges across north Georgia, last four days.
const RAIN_URL = `${USGS}/ogcapi/v0/collections/daily/items?f=json&parameter_code=00045&statistic_id=00006&bbox=-85.7,33.5,-82.5,35.1&time=P4D&limit=3000&properties=monitoring_location_id,value,time`;
const WEATHER_MAX_AGE_MS = 60 * 60 * 1000;
const NWS = 'https://api.weather.gov';
const STOCKING_REPORT_URL = 'https://georgiawildlife.com/sites/default/files/wrd/pdf/trout/Weekly_Stocking_Report.pdf';

// ---------- small helpers ----------

/** @type {import('./pins.js').KeyValueStore} */
const storage = (() => {
  try {
    localStorage.setItem('ga-trout-test', '1');
    localStorage.removeItem('ga-trout-test');
    return localStorage;
  } catch {
    /** @type {Map<string, string>} */
    const m = new Map();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  }
})();

/** @param {string} key @param {any} fallback */
function readJson(key, fallback) {
  try { return JSON.parse(storage.getItem(key) ?? 'null') ?? fallback; } catch { return fallback; }
}
/** @param {string} key @param {any} value */
function writeJson(key, value) {
  try { storage.setItem(key, JSON.stringify(value)); } catch { /* storage full or unavailable */ }
}

/** @param {unknown} s */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Coordinates of a spot, with links that open directions to it. @param {{lat: number, lon: number}} p */
const directionsHtml = (p) => `<p class="where"><span class="coords">${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}</span><br><a href="https://www.google.com/maps/dir/?api=1&destination=${p.lat.toFixed(6)},${p.lon.toFixed(6)}" target="_blank" rel="noopener">Directions in Google Maps</a> · <a href="https://maps.apple.com/?daddr=${p.lat.toFixed(6)},${p.lon.toFixed(6)}" target="_blank" rel="noopener">Apple Maps</a></p>`;
/** A feed-supplied address, only if it is a plain web link. @param {unknown} url */
const webLink = (url) => (typeof url === 'string' && /^https?:\/\//i.test(url.trim()) ? url.trim() : null);
/** @template {HTMLElement} T @param {string} id @returns {T} */
const el = (id) => /** @type {T} */ (document.getElementById(id));
/** @param {string} url */
const getJson = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
};

/** @param {string|number|null} when */
function ago(when) {
  if (!when) return 'unknown time';
  const mins = Math.max(0, Math.round((Date.now() - new Date(when).getTime()) / 60000));
  if (mins < 2) return 'just now';
  if (mins < 90) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 36) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}
/** @param {number} n */
const fmtFlow = (n) => (n >= 100 ? Math.round(n).toLocaleString() : String(Math.round(n * 10) / 10));
/** @param {number} bytes */
const fmtMb = (bytes) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e5) / 10)} MB` : `${Math.round(bytes / 1e6)} MB`);
const todayKey = () => {
  const d = new Date();
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// ---------- map ----------

const savedView = readJson('ga-trout-view', { lat: 34.75, lon: -84.0, zoom: 9 });
const layerPrefs = { streams: true, stocked: true, roads: true, closedRoads: true, trails: true, land: true, gauges: true, access: true, pins: true, basemap: 'topo', ...readJson('ga-trout-layers', {}) };

const map = L.map('map', {
  center: [savedView.lat, savedView.lon], zoom: savedView.zoom, minZoom: 6, maxZoom: 17,
  maxBounds: [[29.0, -87.5], [36.3, -79.0]], zoomControl: false, attributionControl: true,
});
map.attributionControl.setPrefix(false);

// Double tap zooms in on the spot tapped. Done here because the map library's own
// double-tap is unreliable on phones; its double-click zoom is kept for a mouse.
{
  const box = map.getContainer();
  const sheetEl = () => document.getElementById('sheet');
  /** @type {{t: number, x: number, y: number, at: L.LatLng, sheetWasClosed: boolean}|null} */ let firstTap = null;
  /** @type {{x: number, y: number, onMap: boolean, sheetWasClosed: boolean}|null} */ let down = null;
  let ignoreClicksUntil = 0;
  let lastDoubleTap = 0;
  document.addEventListener('touchstart', (e) => {
    const target = /** @type {Node} */ (e.target);
    down = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, onMap: box.contains(target), sheetWasClosed: sheetEl()?.hidden !== false } : null;
    if (e.touches.length > 1) firstTap = null;
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    const up = e.changedTouches[0];
    if (!down || e.touches.length || !up || Math.hypot(up.clientX - down.x, up.clientY - down.y) > 12) { down = null; firstTap = null; return; }
    const now = Date.now();
    // The first tap may have opened a card under the finger, so the second tap can land on that card.
    const onNewCard = !!firstTap?.sheetWasClosed && !!sheetEl()?.contains(/** @type {Node} */ (e.target));
    if (firstTap && (down.onMap || onNewCard) && now - firstTap.t < 350 && Math.hypot(up.clientX - firstTap.x, up.clientY - firstTap.y) < 40) {
      ignoreClicksUntil = now + 500;
      lastDoubleTap = now;
      // A double tap means zoom, so put away any card the first tap opened.
      if (firstTap.sheetWasClosed) closeSheet();
      map.setZoomAround(firstTap.at, Math.min(map.getMaxZoom(), map.getZoom() + 1));
      firstTap = null;
    } else if (down.onMap) {
      const rect = box.getBoundingClientRect();
      firstTap = { t: now, x: up.clientX, y: up.clientY, at: map.containerPointToLatLng([up.clientX - rect.left, up.clientY - rect.top]), sheetWasClosed: down.sheetWasClosed };
    } else {
      firstTap = null;
    }
    down = null;
  }, { passive: true });
  // The second tap's own click must not open a card or press a button, and must not zoom a second time.
  for (const type of ['click', 'dblclick']) {
    document.addEventListener(type, (e) => {
      if (Date.now() < ignoreClicksUntil || (type === 'dblclick' && Date.now() - lastDoubleTap < 1000)) { e.stopPropagation(); e.preventDefault(); }
    }, true);
  }
}
L.control.scale({ imperial: true, metric: false, position: 'bottomleft' }).addTo(map);
map.on('moveend', () => {
  const c = map.getCenter();
  writeJson('ga-trout-view', { lat: c.lat, lon: c.lng, zoom: map.getZoom() });
});

/** @type {Record<string, L.TileLayer>} */
const basemapLayers = {};
for (const [id, b] of Object.entries(BASEMAPS)) {
  const layer = L.tileLayer('', { maxNativeZoom: b.maxNativeZoom, maxZoom: 17, crossOrigin: true, attribution: b.credit });
  layer.getTileUrl = (coords) => b.url({ z: coords.z, x: coords.x, y: coords.y });
  basemapLayers[id] = layer;
}
function applyBasemap() {
  for (const [id, layer] of Object.entries(basemapLayers)) {
    if (id === layerPrefs.basemap) layer.addTo(map); else layer.remove();
  }
}
applyBasemap();

map.createPane('land').style.zIndex = '350';
map.createPane('streams').style.zIndex = '420';
const landRenderer = L.canvas({ pane: 'land' });
const streamRenderer = L.canvas({ pane: 'streams', tolerance: 12 });

/** Which way the map is coloured. @type {import('./views.js').ViewId} */
let mapView = VIEWS.some((v) => v.id === readJson('ga-trout-mapview', DEFAULT_VIEW)) ? readJson('ga-trout-mapview', DEFAULT_VIEW) : DEFAULT_VIEW;
// Filtered streams are few, so they are drawn heavier to stand out.
const streamWeight = () => (filtersOn() ? (map.getZoom() >= 12 ? 5.5 : 4.5) : (map.getZoom() >= 12 ? 3.5 : map.getZoom() >= 10 ? 2.5 : map.getZoom() >= 9 ? 1.4 : 1) * (mapView === 'access' ? 0.7 : 1));

/** @type {L.GeoJSON|null} */ let streamLayer = null;
/** @type {L.GeoJSON|null} */ let landLayer = null;
/** @type {{at: (p: {lat: number, lon: number}) => import('./land.js').LandUnit|null}} */
let landIndex = { at: () => null };
const gaugeGroup = L.layerGroup();
const accessGroup = L.layerGroup();
const pinGroup = L.layerGroup();
const stockedGroup = L.layerGroup();
/** Finds the map line for a stream segment from the snapshot. @type {Map<any, L.Path>} */
const streamLayers = new Map();
/** A marker's tap area: finger-sized, so a near miss does not land on the stream line underneath. */
const HIT = { className: 'hit', iconSize: /** @type {[number, number]} */ ([40, 40]), iconAnchor: /** @type {[number, number]} */ ([20, 20]) };
/** @type {L.Path|null} */ let selectedStream = null;
let streamNotes = createNotes(null);
/** The unselected line weight of whatever is selected. @type {() => number} */ let selectedWeight = () => 0;
/** Forest roads and trails appear from this zoom in. */
const ROUTES_MIN_ZOOM = 11;
const ROUTE_WEIGHT = { road: 3, closed: 2.6, trail: 2.2 };
/** @type {L.GeoJSON|null} */ let roadLayer = null;
/** @type {L.GeoJSON|null} */ let closedRoadLayer = null;
/** @type {L.GeoJSON|null} */ let trailLayer = null;
/** Finds the map line for a road or trail piece from the snapshot. @type {Map<any, L.Path>} */
const routeLayers = new Map();

/** True while a stream filter is on. */
let filtering = false;
/** @param {string} id @param {L.Layer|null} layer */
function showLayer(id, layer) {
  if (!layer) return;
  // Zoomed out with a filter on, gauge dots would bury the numbered pins, so they wait until you zoom in.
  const crowded = id === 'gauges' && filtering && map.getZoom() < 11;
  if (layerOn(mapView, id, layerPrefs) && !crowded) layer.addTo(map); else layer.remove();
}

// ---------- data ----------

/** @type {{id: string, name: string, lat: number, lon: number, huc?: string}[]} */ let gauges = [];
/** @type {Map<string, L.Marker>} */ const gaugeMarkers = new Map();
/** @type {Map<string, import('./gauges.js').GaugeReading>} */ let readings = new Map();
/** @type {number|null} */ let readingsAt = null;
/** @type {Record<string, Record<string, import('./gauges.js').Normals>>} */ let packedNormals = {};
/** @type {any[]} */ let accessPoints = [];
/** @type {{snapshotDate?: string}} */ let meta = {};

/** Gauges whose normals for the whole year came with the snapshot. @type {Set<string>} */ const fullYearNormals = new Set();
/** @param {string} id @returns {import('./gauges.js').Normals|undefined} */
const normalsToday = (id) => packedNormals[id]?.[todayKey()];

/** Looks up today's normals for a gauge outside the packed set. @param {string} id */
async function fetchNormalsToday(id) {
  const day = todayKey();
  if (packedNormals[id]?.[day] || fullYearNormals.has(id)) return normalsToday(id);
  const res = await getJson(`${USGS}/statistics/v0/observationNormals?monitoring_location_id=${id}&parameter_code=00060&start_date=${day}&end_date=${day}&computation_type=percentile`);
  packedNormals[id] = { ...packedNormals[id], ...parseNormals(res) };
  return normalsToday(id);
}

function restoreCachedReadings() {
  const cached = readJson('ga-trout-readings', null);
  if (!cached?.r) return;
  readings = new Map(cached.r.map((/** @type {any[]} */ r) => [r[0], { id: r[0], lat: r[1], lon: r[2], flowCfs: r[3], heightFt: r[4], waterTempF: r[5], time: r[6] }]));
  readingsAt = cached.t;
}

let loadingReadings = false;
let readingsTried = false;
async function loadReadings() {
  if (loadingReadings) return;
  loadingReadings = true;
  try {
    const res = await getJson(`${USGS}/ogcapi/v0/collections/latest-continuous/items?bbox=${GEORGIA_BBOX}&parameter_code=00060,00065,00010&limit=10000&properties=monitoring_location_id,parameter_code,time,value&f=json`);
    const fresh = parseLatest(res);
    if (fresh.size) {
      readings = fresh;
      readingsAt = Date.now();
      writeJson('ga-trout-readings', { t: readingsAt, r: [...fresh.values()].map((r) => [r.id, r.lat, r.lon, r.flowCfs, r.heightFt, r.waterTempF, r.time]) });
    }
  } catch { /* offline or USGS unavailable: keep the last readings */ }
  loadingReadings = false;
  readingsTried = true;
  paintGauges();
  updateStatus();
}

function updateStatus() {
  const chip = el('status');
  const stale = readingsAt === null || Date.now() - readingsAt > 2 * READINGS_MAX_AGE_MS;
  if (!navigator.onLine) {
    chip.textContent = readingsAt ? `Offline · gauge readings from ${ago(readingsAt)}` : 'Offline · no gauge readings saved';
    chip.hidden = false;
  } else if (stale && readingsTried) {
    chip.textContent = readingsAt ? `Gauge readings from ${ago(readingsAt)}` : 'Gauge readings unavailable';
    chip.hidden = false;
  } else {
    chip.hidden = true;
  }
}

/** Public land is filled more strongly in the access view and faintly in the conditions view. */
const landFill = () => (mapView === 'access' ? 0.4 : mapView === 'conditions' ? 0.12 : 0.22);

/** The gauges that are reporting; streams and search use only these. @type {typeof gauges} */
let liveGauges = [];
/** Goes up whenever the set of reporting gauges changes, so each stream picks its gauge again. */
let liveVersion = 0;
let liveKey = '';

function paintGauges() {
  liveGauges = gauges.filter((g) => !gaugeSilent(readings.get(g.id), readingsAt));
  const key = liveGauges.map((g) => g.id).join();
  if (key !== liveKey) { liveKey = key; liveVersion++; }
  restyleStreams();
  for (const g of gauges) {
    const status = flowStatus(readings.get(g.id)?.flowCfs, normalsToday(g.id));
    const marker = gaugeMarkers.get(g.id);
    if (!marker) continue;
    // A gauge with nothing posted in two weeks stays off the map until it reports again.
    if (gaugeSilent(readings.get(g.id), readingsAt)) { gaugeGroup.removeLayer(marker); continue; }
    if (!gaugeGroup.hasLayer(marker)) gaugeGroup.addLayer(marker);
    marker.setIcon(L.divIcon({ html: `<div class="gauge-icon ${status}"></div>`, ...HIT }));
  }
}

function buildGauges() {
  gaugeGroup.clearLayers();
  gaugeMarkers.clear();
  for (const g of gauges) {
    const marker = L.marker([g.lat, g.lon], { title: g.name, keyboard: false, icon: L.divIcon({ html: '<div class="gauge-icon"></div>', ...HIT }) });
    marker.on('click', () => showGauge(g));
    gaugeMarkers.set(g.id, marker);
    marker.addTo(gaugeGroup);
  }
  paintGauges();
}

const ACCESS_LETTERS = { ramp: 'R', accessible: 'A', 'wma-parking': 'P', 'forest-site': 'F' };
function drawAccess() {
  accessGroup.clearLayers();
  if (!layerOn(mapView, 'access', layerPrefs) || map.getZoom() < 11) return;
  const b = map.getBounds().pad(0.2);
  for (const f of accessPoints) {
    const [lon, lat] = f.geometry.coordinates;
    if (!b.contains([lat, lon])) continue;
    const kind = /** @type {keyof typeof ACCESS_LETTERS} */ (f.properties.kind);
    const marker = L.marker([lat, lon], { keyboard: false, icon: L.divIcon({ html: `<div class="access-icon">${ACCESS_LETTERS[kind] ?? '?'}</div>`, ...HIT }) });
    marker.on('click', () => showAccess(f.properties, { lat, lon }));
    marker.addTo(accessGroup);
  }
}
map.on('moveend', drawAccess);
map.on('zoomend', () => {
  streamLayer?.setStyle({ weight: streamWeight() });
  selectedStream?.setStyle({ weight: selectedWeight() + 4 });
  showRoutes();
  showLayer('gauges', gaugeGroup);
  stockedGroup.eachLayer((l) => /** @type {L.Path} */ (l).setStyle({ weight: streamWeight() + 8 }));
});

async function loadSnapshot() {
  const [streams, land, access, gaugeList, metaJson] = await Promise.all([
    getJson('data/trout-streams.geojson'), getJson('data/land.geojson'), getJson('data/access.geojson'),
    getJson('data/gauges.json'), getJson('data/meta.json').catch(() => ({})),
  ]);
  // Added after the first release, so an older saved copy of the app may not have it yet.
  const routes = await getJson('data/routes.geojson').catch(() => ({ features: [] }));
  streamNotes = createNotes(await getJson('data/stream-notes.json').catch(() => null));
  meta = metaJson;

  landIndex = createLandIndex(land);
  landLayer = L.geoJSON(land, {
    pane: 'land', interactive: false,
    style: (f) => {
      const forest = /forest service/i.test(f?.properties?.MANAGING_A ?? '');
      return { renderer: landRenderer, color: forest ? '#5d7d2e' : '#2e7d32', weight: 1, fillColor: forest ? '#78962f' : '#2e7d32', fillOpacity: landFill() };
    },
  });
  showLayer('land', landLayer);

  // Draw ordinary streams first so special-regulation water sits on top.
  const order = { standard: 0, special: 1, 'delayed-harvest': 2 };
  for (const f of streams.features) f.properties.kind = streamDetails(f.properties).kind;
  streams.features.sort((/** @type {any} */ a, /** @type {any} */ b) => order[/** @type {keyof typeof order} */ (a.properties.kind)] - order[/** @type {keyof typeof order} */ (b.properties.kind)]);
  streamLayer = L.geoJSON(streams, {
    pane: 'streams', bubblingMouseEvents: false,
    style: (f) => ({ renderer: streamRenderer, color: streamLook('rules', f?.properties.kind, 'unknown').color, weight: streamWeight(), opacity: 0.95 }),
    onEachFeature: (f, layer) => {
      streamLayers.set(f, /** @type {L.Path} */ (layer));
      layer.on('click', (/** @type {any} */ e) => {
        if (pinMode) return;
        selectStream(/** @type {L.Path} */ (layer));
        showStream(f.properties, { lat: e.latlng.lat, lon: e.latlng.lng });
      });
    },
  });
  showLayer('streams', streamLayer);
  buildRoutes(routes);
  drawStocked();

  accessPoints = access.features.filter((/** @type {any} */ f) => f.geometry);
  showLayer('access', accessGroup);
  drawAccess();

  gauges = gaugeList;
  buildGauges();
  showLayer('gauges', gaugeGroup);

  search = createSearch({ streams: streams.features, land: land.features, access: accessPoints, routes: routes.features, gauges, pins: () => pins.list() });

  getJson('data/normals.json').then((n) => { for (const id of Object.keys(n)) fullYearNormals.add(id); packedNormals = { ...packedNormals, ...n }; paintGauges(); }).catch(() => {});
}

// ---------- stocking ----------

/** @type {import('./stocking.js').StockedStretch[]} */ let stocked = [];
/** @type {number|null} */ let stockedAt = null;
/** @type {any} */ let stockedRaw = null;

const STOCKED_COLORS = { week: '#ffc400', fortnight: '#ffe58a' };

function drawStocked() {
  stockedGroup.clearLayers();
  if (stockedRaw) stocked = parseStocked(stockedRaw); // re-date against today
  for (const s of stocked) {
    if (s.recency === 'older') continue;
    const line = L.polyline(s.lines.map((l) => l.map(([lon, lat]) => /** @type {[number, number]} */ ([lat, lon]))), {
      renderer: streamRenderer, pane: 'streams', bubblingMouseEvents: false,
      color: STOCKED_COLORS[s.recency], weight: streamWeight() + 8, opacity: 0.85, lineCap: 'round',
    });
    // Only reached where no trout stream line is drawn on top of it.
    line.on('click', () => { if (!pinMode) showStocked(s); });
    line.addTo(stockedGroup);
  }
  showLayer('stocked', stockedGroup);
  // Sit underneath the stream lines, as a glow around them.
  stockedGroup.eachLayer((l) => /** @type {L.Path} */ (l).bringToBack());
}

function restoreCachedStocked() {
  const cached = readJson('ga-trout-stocked', null);
  if (!cached?.data) return;
  stockedRaw = cached.data;
  stockedAt = cached.t;
  stocked = parseStocked(stockedRaw);
}

async function loadStocked() {
  try {
    const fresh = await getJson(STOCKED_URL);
    if (!Array.isArray(fresh?.features)) throw new Error('unexpected reply');
    stockedRaw = fresh;
    stockedAt = Date.now();
    writeJson('ga-trout-stocked', { t: stockedAt, data: fresh });
  } catch { /* offline or DNR unavailable: keep the last copy */ }
  drawStocked();
  if (filtersOn()) applyFilters();
}

/** @param {import('./stocking.js').StockedStretch} s */
const stockedDay = (s) => new Date(`${s.date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
/** @param {import('./stocking.js').StockedStretch} s */
const stockedWhen = (s) => `${stockedDay(s)} · ${s.daysAgo <= 0 ? 'today' : s.daysAgo === 1 ? 'yesterday' : `${s.daysAgo} days ago`} · ${s.weekends === 0 ? 'no weekend since' : s.weekends === 1 ? '1 weekend since' : `${s.weekends} weekends since`}`;
const stockedSource = () => `Stocking dates come from Georgia DNR's stocked-streams map layer${stockedAt ? `, read ${ago(stockedAt)}` : ''}.`;

/** @param {import('./stocking.js').StockedStretch} s */
function showStocked(s) {
  selectStream(null);
  openSheet(`
    <h2>${esc(s.name)}</h2>
    <p class="sub">Stocked stretch · Georgia DNR</p>
    <div class="badges"><span class="badge stocked">Stocked ${esc(stockedWhen(s))}</span></div>
    <p class="small">Tap the blue stream line for its regulations and nearest gauge.</p>
    <h3>Land at this spot</h3>${landHtml(landIndex.at(s.center))}
    ${directionsHtml(s.center)}
    <p class="notice">${esc(stockedSource())}</p>`);
  reveal(s.center);
}

function showStockingList() {
  /** @param {string} title @param {import('./stocking.js').StockedStretch[]} items */
  const group = (title, items) => (items.length ? `<h3>${title}</h3>${items.map((s) => `<button type="button" class="card" data-stocked="${stocked.indexOf(s)}"><b>${esc(s.name)}</b><br><span class="small">${esc(stockedWhen(s))}</span></button>`).join('')}` : '');
  const week = stocked.filter((s) => s.recency === 'week');
  const fortnight = stocked.filter((s) => s.recency === 'fortnight');
  const older = stocked.filter((s) => s.recency === 'older');
  const content = openSheet(`<h2>Stocking</h2>
    ${stocked.length ? '' : `<p>${navigator.onLine ? 'No stocking information could be read from Georgia DNR just now.' : 'No stocking information is saved on this phone yet. Open the app once with a connection.'}</p>`}
    ${stocked.length && !week.length && !fortnight.length ? '<div class="card">Nothing has been stocked in the last two weeks. DNR stocks mostly from March into September, with a few delayed-harvest stockings over winter.</div>' : ''}
    ${group('Last 7 days', week)}${group('8 to 14 days ago', fortnight)}${group('Earlier', older)}
    <p><a href="${STOCKING_REPORT_URL}" target="_blank" rel="noopener">Open DNR's weekly stocking report (PDF)</a></p>
    <p class="notice">${esc(stockedSource())} Each stream shows the last date DNR recorded for it. Names are DNR's: DH is delayed harvest, T.W. is tailwater.</p>`);
  content.addEventListener('click', (e) => {
    const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('button[data-stocked]'));
    const s = b && stocked[Number(b.dataset.stocked)];
    if (!s) return;
    map.setView([s.center.lat, s.center.lon], Math.max(map.getZoom(), 14), { animate: false });
    showStocked(s);
  });
}

/** @param {L.Path|null} layer @param {() => number} [weight] */
function selectStream(layer, weight = streamWeight) {
  selectedStream?.setStyle({ weight: selectedWeight() });
  selectedStream = layer;
  selectedWeight = weight;
  layer?.setStyle({ weight: weight() + 4 });
  layer?.bringToFront();
}

// ---------- forest roads and trails ----------

/** Which map layer a road or trail record belongs to. @param {any} props @returns {'road'|'closed'|'trail'} */
const routeKind = (props) => (props.kind !== 'road' ? 'trail' : props.closed ? 'closed' : 'road');

/** @param {any} routes  the snapshot's roads and trails */
function buildRoutes(routes) {
  /** @param {'road'|'closed'|'trail'} kind */
  const build = (kind) => L.geoJSON(/** @type {any} */ ({ type: 'FeatureCollection', features: routes.features.filter((/** @type {any} */ f) => routeKind(f.properties) === kind) }), {
    pane: 'streams', bubblingMouseEvents: false,
    style: (f) => (kind === 'road'
      ? { renderer: streamRenderer, color: '#7a4a1e', weight: ROUTE_WEIGHT.road, opacity: 0.9, dashArray: routeDetails(f?.properties).vehicle === 'high-clearance' ? '7 6' : undefined }
      : kind === 'closed'
        ? { renderer: streamRenderer, color: '#5f5f5f', weight: ROUTE_WEIGHT.closed, opacity: 0.9, dashArray: '9 4 2 4' }
        : { renderer: streamRenderer, color: '#1b1b1b', weight: ROUTE_WEIGHT.trail, opacity: 0.85, dashArray: '2 6', lineCap: 'round' }),
    onEachFeature: (f, layer) => {
      routeLayers.set(f, /** @type {L.Path} */ (layer));
      layer.on('click', (/** @type {any} */ e) => {
        if (pinMode) return;
        selectStream(/** @type {L.Path} */ (layer), () => ROUTE_WEIGHT[kind]);
        showRoute(f.properties, { lat: e.latlng.lat, lon: e.latlng.lng });
      });
    },
  });
  roadLayer = build('road');
  closedRoadLayer = build('closed');
  trailLayer = build('trail');
  showRoutes();
}

/** Roads and trails are only drawn zoomed in, and always underneath the streams. */
function showRoutes() {
  const near = map.getZoom() >= ROUTES_MIN_ZOOM;
  for (const [id, layer] of /** @type {const} */ ([['roads', roadLayer], ['closedRoads', closedRoadLayer], ['trails', trailLayer]])) {
    if (!layer) continue;
    const want = near && layerPrefs[id];
    if (want === map.hasLayer(layer)) continue;
    if (!want) { layer.remove(); continue; }
    layer.addTo(map);
    layer.eachLayer((l) => { if (l !== selectedStream) /** @type {L.Path} */ (l).bringToBack(); });
    stockedGroup.eachLayer((l) => /** @type {L.Path} */ (l).bringToBack());
  }
}

/** @param {any} props @param {{lat: number, lon: number}} point */
function showRoute(props, point) {
  const d = routeDetails(props);
  const road = d.kind === 'road';
  const facts = [d.surface && `Surface: ${d.surface}`, d.miles !== null && `This piece: ${d.miles < 0.1 ? 'under 0.1' : d.miles} mi`].filter(Boolean).join(' · ');
  const uses = road ? '' : d.uses.length
    ? `<h3>Managed for</h3><p>${d.uses.map((u) => `${esc(u.use)} <span class="small">(${esc(u.season)})</span>`).join('<br>')}</p>`
    : '<p class="small">The Forest Service lists no managed uses for this trail.</p>';
  openSheet(`
    <h2>${esc(road && d.name ? `${d.title} · ${d.name}` : d.title)}</h2>
    <p class="sub">${road ? (d.closed ? 'Forest Service road · closed to vehicles' : 'Forest Service road') : d.kind === 'water-trail' ? `Forest Service water trail${d.name ? ` · ${esc(d.name)}` : ''}` : `Forest Service trail${d.name ? ` · ${esc(d.name)}` : ''}`}</p>
    ${d.vehicleText ? `<div class="badges"><span class="badge ${d.vehicle === 'passenger' ? 'public' : 'private'}">${esc(d.vehicleText)}</span></div>` : ''}
    ${d.closed ? '<p class="small">The Forest Service lists this road as closed to public motor vehicles; many are gated. Such roads are usually open to walk, but obey any posted closure and do not block the gate when you park.</p>' : ''}
    ${facts ? `<p>${esc(facts)}</p>` : ''}${uses}
    <h3>Land at this spot</h3>${landHtml(landIndex.at(point))}
    <div class="row"><button type="button" class="plain" id="pin-from-route">Drop a pin here</button></div>
    ${directionsHtml(point)}
    <p class="notice">Roads and trails come from the US Forest Service, copied ${esc(meta.snapshotDate ?? 'at build time')}. Gates, seasonal closures and storm damage are not shown; check with the ranger district before a long drive.</p>`);
  el('pin-from-route').addEventListener('click', () => showPinForm(point));
  reveal(point);
}

// ---------- sheet ----------

const sheet = el('sheet');
const sheetBody = el('sheet-body');
/** Changes every time the sheet's content changes, so slow work can tell it has been replaced. */
let sheetToken = 0;
/** @param {string} html @returns {HTMLElement} */
function openSheet(html) {
  // A fresh wrapper each time, so listeners on the old content go away with it.
  const content = document.createElement('div');
  content.innerHTML = html;
  sheetBody.replaceChildren(content);
  sheetToken++;
  sheet.classList.remove('short');
  sheet.hidden = false;
  sheet.scrollTop = 0;
  return content;
}
/** Slides the map so a tapped spot is not hidden behind the open sheet. @param {{lat: number, lon: number}} point */
function reveal(point) {
  const visible = map.getSize().y - sheet.offsetHeight;
  const y = map.latLngToContainerPoint([point.lat, point.lon]).y;
  // Keep the spot between the bars at the top and the panel at the bottom.
  const top = 124;
  if (visible > top + 80 && (y > visible - 40 || y < top + 20)) map.panBy([0, y - (top + visible) / 2], { animate: true });
}
function closeSheet() {
  const wasMatchList = sheet.classList.contains('short');
  sheet.hidden = true;
  sheetToken++;
  sheetBody.innerHTML = '';
  selectStream(null);
  // With the list put away, use the whole screen for the pins.
  if (wasMatchList) { sheet.classList.remove('short'); fitMatches(); }
}
el('sheet-close').addEventListener('click', closeSheet);

const notice = `<p class="notice">Boundaries and regulations here are a guide from public data and may be out of date or inexact. Check the <a href="${REGULATIONS_URL}" target="_blank" rel="noopener">current Georgia trout regulations</a> before you fish.</p>`;

/** @param {import('./land.js').LandUnit|null} unit */
function landHtml(unit) {
  if (!unit) return '<div class="badges"><span class="badge private">Not on mapped public land</span></div><p class="small">This spot is outside the National Forest and DNR lands in the app. It may be private; ask permission before crossing.</p>';
  return `<div class="badges"><span class="badge public">Public land</span></div><p><b>${esc(unit.name)}</b><br><span class="sub">${esc(unit.type)} · ${esc(unit.manager)}</span></p>`;
}

/** @param {{id: string, name: string, lat: number, lon: number}} g */
function gaugeSummaryHtml(g) {
  const r = readings.get(g.id);
  const status = flowStatus(r?.flowCfs, normalsToday(g.id));
  const flow = r?.flowCfs != null ? `${fmtFlow(r.flowCfs)} cfs` : 'No flow reading';
  return `<b>${esc(g.name)}</b><br><span>${flow}</span> <span class="badge ${status}">${STATUS_WORDS[status]}</span><br><span class="small">${r?.time ? `Measured ${ago(r.time)}` : 'No recent reading'}</span>`;
}

/**
 * How a stream's gauge relates to it, in a sentence.
 * @param {NonNullable<ReturnType<typeof streamGauge>>} near @param {{name: string, basin: string}} stream
 */
function gaugeRelationText(near, stream) {
  const miles = `${(near.km * 0.621371).toFixed(1)} mi away in a straight line`;
  const basin = basinOfHuc(near.gauge.huc);
  if (near.relation === 'same-stream') return `${miles}. By its name this gauge is on ${stream.name}.`;
  if (near.relation === 'same-basin') return `${miles}. Same river basin (${stream.basin}) but a different stream, so use it as a rough guide to rain and flow.`;
  if (near.relation === 'other-basin') return `${miles}. Different river basin (${basin}); no gauge in the ${stream.basin} basin is within 15 miles, so it may not match this stream.`;
  return `${miles}; it may be on a different stream.`;
}

/** @param {Record<string, any>} props @param {{lat: number, lon: number}} point */
function showStream(props, point) {
  const d = streamDetails(props);
  const near = streamGauge(point, { name: d.name ?? '', basin: d.basin ?? '' }, liveGauges);
  const badges = [
    '<span class="badge">Designated trout stream</span>',
    d.delayedHarvest ? '<span class="badge dh">Delayed harvest</span>' : '',
    d.specialRegulation ? '<span class="badge special">Special regulations</span>' : '',
    d.heavilyStocked ? '<span class="badge stocked">Heavily stocked</span>' : '',
    CONDITION_WORDS[conditionsAt(near)] ? `<span class="badge ${conditionsAt(near) === 'good' ? 'near' : conditionsAt(near) === 'low' ? 'below' : 'above'}">${CONDITION_WORDS[conditionsAt(near)]}</span>` : '',
  ].join('');
  const lastStocked = stockedNear(point, stocked);
  const note = streamNotes.for(d.name ?? '', d.basin ?? '');
  const noteHtml = note ? `<h3>Angler notes</h3>${note.quiet ? '<p class="small">A little-known creek: not much has been written about it, so these notes are short. Expect to work things out yourself.</p>' : ''}<ul class="notes">${note.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>
    <details class="sources"><summary>Sources and caution</summary>
      <p class="small">Written for this app on ${esc(note.compiled)} from public web pages, agency reports, fly shop reports and forum posts; newer reports were preferred. Nobody has checked these on the water, and closures, stocking and access change, so confirm before a long drive. Sources marked “summary only” could not be opened and were read only as search-result summaries.</p>
      ${note.sources.length ? `<ul class="small">${note.sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>${s.year ? ` (${s.year})` : ''}${s.opened ? '' : ' · summary only'}</li>`).join('')}</ul>` : ''}
    </details>` : '';
  const reg = d.regulationText
    ? `<div class="reg">${esc(d.regulationText)}</div>`
    : d.specialRegulation
      ? `<div class="reg">Special rules apply on this water; DNR's map gives no wording for it.</div>`
      : '<p class="small">No special regulation listed. General trout rules apply.</p>';
  const regLink = webLink(d.regulationLink);
  openSheet(`
    <h2>${esc(d.name)}</h2>
    <p class="sub">${d.basin ? `${esc(d.basin)} basin` : 'Georgia DNR trout stream'}</p>
    <div class="badges">${badges}</div>
    ${lastStocked ? `<h3>Stocking</h3><p>Last stocked <b>${esc(stockedWhen(lastStocked))}</b><br><span class="small">DNR lists this stretch as ${esc(lastStocked.name)}.</span></p>` : ''}
    <h3>Weather</h3>${rainHtml(point)}<div id="forecast"><p class="small">Loading the forecast…</p></div>
    <h3>Regulation</h3>${reg}
    ${noteHtml}${regLink ? `<p class="small"><a href="${esc(regLink)}" target="_blank" rel="noopener">Full rules in the Georgia regulations</a> (needs a connection)</p>` : ''}
    <h3>Land at this spot</h3>${landHtml(landIndex.at(point))}
    <h3>Nearest gauge</h3>
    ${near ? `<button type="button" class="card" id="open-gauge">${gaugeSummaryHtml(near.gauge)}<br><span class="small">${esc(gaugeRelationText(near, { name: d.name ?? 'this stream', basin: d.basin ?? '' }))}</span></button>` : '<p class="small">No USGS gauge within 15 miles.</p>'}
    <div class="row"><button type="button" class="plain" id="pin-this">Drop a pin here</button></div>
    ${notice}`);
  reveal(point);
  fillForecast(point);
  if (near) el('open-gauge').addEventListener('click', () => { map.panTo([near.gauge.lat, near.gauge.lon]); showGauge(near.gauge); });
  el('pin-this').addEventListener('click', () => showPinForm(point));
}

/** @param {import('./land.js').LandUnit} unit */
function showLand(unit) {
  openSheet(`
    <h2>${esc(unit.name)}</h2>
    <p class="sub">${esc(unit.type)} · ${esc(unit.manager)}</p>
    <div class="badges"><span class="badge public">Public land</span></div>
    ${webLink(unit.link) ? `<p><a href="${esc(webLink(unit.link))}" target="_blank" rel="noopener">Manager's page for this land</a></p>` : ''}
    ${notice}`);
}

/**
 * @param {{date: string, flowCfs: number}[]} trend
 * @param {number|null} current
 * @param {import('./gauges.js').Normals|undefined} normals
 */
function trendSvg(trend, current, normals) {
  const points = trendPoints(trend, current).map((p) => ({ label: p.date ? p.date.slice(5) : 'now', v: p.flowCfs, date: p.date }));
  if (points.length < 2) return '<p class="small">No trend available.</p>';
  const W = 320, H = 110, padX = 14, top = 10, bottom = 20;
  const values = points.map((p) => p.v);
  const lo = Math.min(...values, normals ? normals[0] : Infinity);
  const hi = Math.max(...values, normals ? normals[2] : -Infinity);
  const span = hi - lo || 1;
  /** @param {number} v */
  const y = (v) => top + (H - top - bottom) * (1 - (v - lo) / span);
  /** @param {number} i */
  const x = (i) => padX + ((W - 2 * padX) * i) / (points.length - 1);
  const step = (W - 2 * padX) / (points.length - 1);
  const line = points.map((p, i) => `${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const band = normals ? `<rect x="${padX}" y="${y(normals[2]).toFixed(1)}" width="${W - 2 * padX}" height="${Math.max(1, y(normals[0]) - y(normals[2])).toFixed(1)}" fill="#2e8b57" opacity=".18"/>` : '';
  const last = points.length - 1;
  /** @param {string|null} date */
  const dayName = (date) => (date ? new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : 'Latest reading');
  return `<svg class="trend" viewBox="0 0 ${W} ${H}" role="group" aria-label="Flow over the last week. Tap a day to see its flow.">${band}
    <line id="trend-mark" x1="0" x2="0" y1="${top - 4}" y2="${H - bottom}" stroke="#1b2420" stroke-width="1" stroke-dasharray="3 3" visibility="hidden"/>
    <polyline points="${line}" fill="none" stroke="#0b6e8a" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    ${points.map((p, i) => `<circle class="trend-dot" cx="${x(i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="${i === last ? 4 : 3}" fill="#0b6e8a"/>`).join('')}
    <text x="${padX}" y="${H - 4}" font-size="11" fill="#5d6a63">${esc(points[0].label)}</text>
    <text x="${W - padX}" y="${H - 4}" font-size="11" fill="#5d6a63" text-anchor="end">${esc(points[last].label)}</text>
    ${points.map((p, i) => `<rect class="trend-day" x="${(x(i) - step / 2).toFixed(1)}" y="0" width="${step.toFixed(1)}" height="${H}" fill="transparent" tabindex="0" role="button" aria-label="${esc(dayName(p.date))}: ${fmtFlow(p.v)} cfs" data-x="${x(i).toFixed(1)}" data-read="${esc(dayName(p.date))}: ${fmtFlow(p.v)} cfs${p.date ? ', daily average' : ''}"/>`).join('')}</svg>
    <p id="trend-read" class="trend-read" aria-live="polite">Tap a day on the chart to see its flow.</p>
    <p class="small">Daily average flow, low ${fmtFlow(Math.min(...values))} to high ${fmtFlow(Math.max(...values))} cfs.${normals ? ' Green band is the normal range for today.' : ''}</p>`;
}

/** Lets a tap on the flow chart show that day's flow. */
function wireTrend() {
  const chart = document.querySelector('#sheet-body svg.trend');
  if (!chart) return;
  /** @param {Event} e */
  const pick = (e) => {
    const day = /** @type {SVGElement|null} */ (/** @type {Element} */ (e.target).closest('.trend-day'));
    if (!day) return;
    const mark = /** @type {SVGElement} */ (chart.querySelector('#trend-mark'));
    mark.setAttribute('x1', day.dataset.x ?? '0');
    mark.setAttribute('x2', day.dataset.x ?? '0');
    mark.setAttribute('visibility', 'visible');
    const read = el('trend-read');
    read.innerHTML = `<b>${esc(day.dataset.read)}</b>`;
  };
  chart.addEventListener('click', pick);
  chart.addEventListener('keydown', (e) => { if (/** @type {KeyboardEvent} */ (e).key === 'Enter' || /** @type {KeyboardEvent} */ (e).key === ' ') { e.preventDefault(); pick(e); } });
}

/** @param {{id: string, name: string, lat: number, lon: number, huc?: string}} g */
async function showGauge(g) {
  /** @param {string} trendHtml */
  const render = (trendHtml) => {
    const r = readings.get(g.id);
    const normals = normalsToday(g.id);
    const status = flowStatus(r?.flowCfs, normals);
    /** @param {number|null|undefined} v @param {string} unit */
    const cell = (v, unit) => `<div class="reading"><b>${v != null ? (unit === 'cfs' ? fmtFlow(v) : v) : '—'}</b><span>${unit}</span></div>`;
    openSheet(`
      <h2>${esc(g.name)}</h2>
      <p class="sub">USGS stream gauge ${esc(g.id.replace('USGS-', ''))}${basinOfHuc(g.huc) ? ` · ${esc(basinOfHuc(g.huc))} basin` : ''}</p>
      <div class="badges"><span class="badge ${status}">${STATUS_WORDS[status]}</span></div>
      <div class="readings">${cell(r?.flowCfs, 'cfs')}${cell(r?.heightFt, 'ft gauge height')}${cell(r?.waterTempF, '°F water')}</div>
      <p class="small">${r?.time ? `Measured ${ago(r.time)}` : 'No recent reading from this gauge'}${r?.waterTempF == null ? ' · this gauge does not report water temperature' : ''}</p>
      ${normals ? `<p class="small">Normal for today is ${fmtFlow(normals[0])} to ${fmtFlow(normals[2])} cfs (middle half of past years); the median is ${fmtFlow(normals[1])}.</p>` : '<p class="small">USGS has no normal range for this gauge and date.</p>'}
      <h3>Last 7 days</h3>${trendHtml}
      <p><a href="https://waterdata.usgs.gov/monitoring-location/${esc(g.id)}/" target="_blank" rel="noopener">Open this gauge at USGS</a></p>
      ${directionsHtml(g)}
      <p class="notice">Readings are provisional USGS data.</p>`);
  };
  render('<p class="small">Loading trend…</p>');
  reveal(g);
  const mine = sheetToken;
  const [trend] = await Promise.all([
    getJson(`${USGS}/ogcapi/v0/collections/daily/items?monitoring_location_id=${g.id}&parameter_code=00060&statistic_id=00003&time=P9D&properties=time,value&f=json`).then(parseTrend).catch(() => null),
    fetchNormalsToday(g.id).catch(() => undefined),
  ]);
  paintGauges();
  if (sheetToken !== mine) return; // another panel was opened meanwhile
  render(trend ? trendSvg(trend, readings.get(g.id)?.flowCfs ?? null, normalsToday(g.id)) : '<p class="small">Trend needs a connection.</p>');
  wireTrend();
}

/** @param {Record<string, any>} p @param {{lat: number, lon: number}} point */
function showAccess(p, point) {
  const yn = (/** @type {any} */ v) => (v === 'Y' ? 'Yes' : v === 'N' ? 'No' : 'Unknown');
  const directions = `${directionsHtml(point)}`;
  let html;
  if (p.kind === 'ramp') {
    html = `<h2>${esc(p.Name || 'Boat ramp')}</h2><p class="sub">Boat ramp · ${esc(p.Waterbody || '')}${p.County ? ` · ${esc(p.County)} County` : ''}</p>
      <div class="card">Ramp: ${esc(p.RampType || 'Unknown')}<br>Fee: ${yn(p.Fee)} · Parking: ${yn(p.Parking)}<br>Bank fishing: ${yn(p.BankFish)} · Canoe access: ${yn(p.CanoeAcc)}${p.Status ? `<br>Status: ${esc(p.Status)}` : ''}</div>`;
  } else if (p.kind === 'accessible') {
    html = `<h2>${esc(p.Location || 'Accessible fishing site')}</h2><p class="sub">Accessible trout fishing site${p.Type ? ` · ${esc(p.Type)}` : ''}</p>${p.Directions ? `<div class="card">${esc(p.Directions)}</div>` : ''}`;
  } else if (p.kind === 'forest-site') {
    const facts = [p.fee === 'Y' ? 'Fee charged' : p.fee === 'N' ? 'No fee' : '', p.restroom].filter(Boolean).join(' · ');
    html = `<h2>${esc(p.name)}</h2><p class="sub">Forest Service ${esc(String(p.type).toLowerCase())}</p>
      ${facts || p.feeText ? `<div class="card">${esc(facts)}${facts && p.feeText ? '<br>' : ''}${esc(p.feeText || '').replace(/\n/g, '<br>')}</div>` : ''}
      ${webLink(p.url) ? `<p><a href="${esc(webLink(p.url))}" target="_blank" rel="noopener">Forest Service page for this site (needs a connection)</a></p>` : ''}`;
  } else {
    html = `<h2>${esc(p.Name || 'Parking area')}</h2><p class="sub">WMA parking · ${esc(p.PropName || '')}</p>${p.Surface || p.Comments ? `<div class="card">${esc([p.Surface, p.Comments].filter(Boolean).join(' · '))}</div>` : ''}`;
  }
  openSheet(`${html}${directions}<h3>Land at this spot</h3>${landHtml(landIndex.at(point))}<p class="notice">Access points come from Georgia DNR and the US Forest Service and may be closed or changed.</p>`);
  reveal(point);
}

map.on('click', (e) => {
  if (pinMode) return;
  const unit = landIndex.at({ lat: e.latlng.lat, lon: e.latlng.lng });
  if (unit) { selectStream(null); showLand(unit); reveal({ lat: e.latlng.lat, lon: e.latlng.lng }); } else closeSheet();
});

// ---------- pins ----------

const pins = createPinStore(storage);
let pinMode = false;

function drawPins() {
  pinGroup.clearLayers();
  for (const pin of pins.list()) {
    const type = PIN_TYPES.find((t) => t.id === pin.type) ?? PIN_TYPES[4];
    const marker = L.marker([pin.lat, pin.lon], { keyboard: false, icon: L.divIcon({ className: '', html: `<div class="pin-icon" style="background:${type.color}"></div>`, iconSize: [26, 26], iconAnchor: [13, 26] }) });
    marker.on('click', () => showPin(pin.id));
    marker.addTo(pinGroup);
  }
}

/** @param {import('./pins.js').PinType} selected */
const typeButtons = (selected) => `<div class="types" id="pin-types">${PIN_TYPES.map((t) => `<button type="button" data-type="${t.id}" class="${t.id === selected ? 'on' : ''}">${esc(t.label)}</button>`).join('')}</div>`;
function wireTypeButtons() {
  el('pin-types').addEventListener('click', (e) => {
    const b = /** @type {HTMLElement} */ (e.target).closest('button');
    if (!b) return;
    for (const other of el('pin-types').querySelectorAll('button')) other.classList.toggle('on', other === b);
  });
}
const chosenType = () => /** @type {import('./pins.js').PinType} */ (/** @type {HTMLElement|null} */ (el('pin-types').querySelector('button.on'))?.dataset.type ?? 'other');

/** @param {{lat: number, lon: number}} point */
function showPinForm(point) {
  openSheet(`<h2>New pin</h2><p class="sub">${point.lat.toFixed(5)}, ${point.lon.toFixed(5)}</p>
    <h3>Type</h3>${typeButtons('good-water')}
    <h3>Note</h3><textarea id="pin-note" placeholder="What is here?"></textarea>
    <div class="row"><button type="button" class="primary" id="pin-save">Save pin</button></div>
    <p class="small">Pins stay on this phone only. Back them up from the menu.</p>`);
  wireTypeButtons();
  el('pin-save').addEventListener('click', () => {
    let pin;
    try {
      pin = pins.add({ lat: point.lat, lon: point.lon, type: chosenType(), note: /** @type {HTMLTextAreaElement} */ (el('pin-note')).value.trim() });
    } catch {
      return flash('Could not save the pin: this phone\'s storage for the app is full.');
    }
    drawPins();
    showPin(pin.id);
  });
}

/** @param {string} id */
function showPin(id) {
  const pin = pins.list().find((p) => p.id === id);
  if (!pin) return closeSheet();
  const type = PIN_TYPES.find((t) => t.id === pin.type) ?? PIN_TYPES[4];
  openSheet(`<h2>${esc(type.label)}</h2><p class="sub">Pinned ${new Date(pin.date).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })} · ${pin.lat.toFixed(5)}, ${pin.lon.toFixed(5)}</p>
    <h3>Type</h3>${typeButtons(pin.type)}
    <h3>Note</h3><textarea id="pin-note">${esc(pin.note)}</textarea>
    <div class="row"><button type="button" class="primary" id="pin-save">Save changes</button><button type="button" class="danger plain" id="pin-delete">Delete</button></div>
    ${directionsHtml(pin)}
    <h3>Land at this spot</h3>${landHtml(landIndex.at(pin))}`);
  reveal(pin);
  wireTypeButtons();
  el('pin-save').addEventListener('click', () => {
    pins.update(id, { type: chosenType(), note: /** @type {HTMLTextAreaElement} */ (el('pin-note')).value.trim() });
    drawPins();
    closeSheet();
  });
  const del = el('pin-delete');
  del.addEventListener('click', () => {
    if (del.dataset.armed) { pins.remove(id); drawPins(); closeSheet(); } else { del.dataset.armed = '1'; del.textContent = 'Tap again to delete'; }
  });
}

/** @param {boolean} on */
function setPinMode(on) {
  pinMode = on;
  el('crosshair').hidden = !on;
  el('pin-bar').hidden = !on;
  el('btn-pin').classList.toggle('on', on);
  if (on) { closeSheet(); closeSearch(); }
}
const setPinModeOff = () => { if (pinMode) setPinMode(false); };
el('btn-pin').addEventListener('click', () => setPinMode(!pinMode));
el('pin-cancel').addEventListener('click', () => setPinMode(false));
el('pin-here').addEventListener('click', () => {
  const c = map.getCenter();
  setPinMode(false);
  showPinForm({ lat: c.lat, lon: c.lng });
});

async function backupPins() {
  const name = `ga-trout-pins-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([pins.backup()], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Georgia Trout Map pins' }); return; } catch (e) { if (/** @type {Error} */ (e).name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

el('restore-file').addEventListener('change', async (e) => {
  const input = /** @type {HTMLInputElement} */ (e.target);
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  let message;
  try {
    const added = pins.restore(await file.text());
    drawPins();
    message = added ? `Restored ${added} pin${added === 1 ? '' : 's'}.` : 'Every pin in that backup is already on this phone.';
  } catch (err) {
    message = /** @type {Error} */ (err).message;
  }
  showMenu(message);
});

// ---------- GPS ----------

/** @type {number|null} */ let watchId = null;
let following = false;
/** @type {L.Marker|null} */ let meMarker = null;
/** @type {L.Circle|null} */ let meCircle = null;

function stopGps() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  following = false;
  meMarker?.remove(); meCircle?.remove();
  meMarker = meCircle = null;
  el('btn-locate').classList.remove('on');
}
/** @param {string} text */
function flash(text) {
  const chip = el('status');
  chip.textContent = text;
  chip.hidden = false;
  setTimeout(updateStatus, 5000);
}
el('btn-locate').addEventListener('click', () => {
  if (watchId !== null && following) return stopGps();
  if (watchId !== null) { following = true; el('btn-locate').classList.add('on'); if (meMarker) map.setView(meMarker.getLatLng(), Math.max(map.getZoom(), 14)); return; }
  if (!navigator.geolocation) return flash('This device has no location service.');
  following = true;
  el('btn-locate').classList.add('on');
  watchId = navigator.geolocation.watchPosition((pos) => {
    const at = L.latLng(pos.coords.latitude, pos.coords.longitude);
    if (!meMarker) {
      meCircle = L.circle(at, { radius: pos.coords.accuracy, color: '#1a73e8', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(map);
      meMarker = L.marker(at, { interactive: false, keyboard: false, zIndexOffset: 1000, icon: L.divIcon({ className: '', html: '<div class="me-icon"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }) }).addTo(map);
      map.setView(at, Math.max(map.getZoom(), 14));
    } else {
      meMarker.setLatLng(at);
      meCircle?.setLatLng(at).setRadius(pos.coords.accuracy);
      if (following) map.panTo(at);
    }
  }, (err) => {
    // Only a refusal ends tracking; a weak signal under trees keeps the last position and keeps trying.
    if (err.code === 1) { stopGps(); flash('Location is blocked. Allow it for this app in Settings.'); }
    else flash(meMarker ? 'GPS signal lost. Showing your last position.' : 'Still looking for a GPS signal…');
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
});
map.on('dragstart', () => {
  if (!following) return;
  following = false;
  el('btn-locate').classList.remove('on');
});

// ---------- layers panel ----------

function showLayers() {
  /** @param {string} id @param {string} label */
  const check = (id, label) => `<label class="check"><input type="checkbox" data-layer="${id}" ${/** @type {any} */ (layerPrefs)[id] ? 'checked' : ''}>${label}</label>`;
  const content = openSheet(`<h2>Layers</h2>
    <h3>Map background</h3>
    <div class="types" id="basemaps">${Object.entries(BASEMAPS).map(([id, b]) => `<button type="button" data-basemap="${id}" class="${layerPrefs.basemap === id ? 'on' : ''}">${b.label}</button>`).join('')}</div>
    <p class="small">Lidar is bare-ground terrain shading from USGS laser surveys: it shows old roadbeds, benches and the shape of the stream bottom under the trees. It loads more slowly and needs a connection.</p>
    ${check('streams', 'Trout streams')}${check('stocked', 'Recently stocked')}${check('roads', 'Forest roads (zoom in to see)')}${check('closedRoads', 'Gated forest roads, closed to vehicles (zoom in to see)')}${check('trails', 'Forest trails (zoom in to see)')}${check('land', 'Public land')}${check('gauges', 'Stream gauges')}${check('access', 'Access points (zoom in to see)')}${check('pins', 'My pins')}
    ${mapView === 'access' ? '<p class="small">The Access view always shows public land, forest roads, trails and access points, and hides gauges and stocking.</p>' : ''}
    <h3>Key: ${VIEWS.find((v) => v.id === mapView)?.label} view</h3>
    ${mapView === 'conditions' ? `<p><span class="key" style="background:${CONDITION_COLORS.good}"></span>Flow near normal on the stream's gauge</p>
    <p><span class="key" style="background:${CONDITION_COLORS.low}"></span>Flow above or below normal</p>
    <p><span class="key" style="background:${CONDITION_COLORS.warm}"></span>Water 68°F or warmer</p>
    <p><span class="key" style="background:${CONDITION_COLORS.unknown}"></span>No gauge to judge by</p>` : mapView === 'access' ? '<p><span class="key"></span>Trout stream</p>' : `<p><span class="key"></span>Designated trout stream</p>
    <p><span class="key special"></span>Special regulations</p>
    <p><span class="key dh"></span>Delayed harvest</p>`}
    <p><span class="key stocked-week"></span>Stocked in the last 7 days</p>
    <p><span class="key stocked-fortnight"></span>Stocked 8 to 14 days ago</p>
    <p><span class="key road"></span>Forest road, passenger cars</p>
    <p><span class="key road rough"></span>Forest road, high clearance only</p>
    <p><span class="key road gated"></span>Forest road closed to motor vehicles</p>
    <p><span class="key trail"></span>Forest trail</p>
    <p><span class="key forest"></span>National Forest</p>
    <p><span class="key land"></span>DNR land: WMAs, state parks and others</p>
    <p><span class="dot" style="background:var(--below)"></span>Gauge below normal</p>
    <p><span class="dot" style="background:var(--near)"></span>Gauge near normal</p>
    <p><span class="dot" style="background:var(--above)"></span>Gauge above normal</p>
    <p><span class="dot" style="background:var(--unknown)"></span>Gauge with no normal range or reading</p>
    <p class="small">Access points: R boat ramp, A accessible fishing site, P WMA parking, F Forest Service trailhead, campground or day-use site.</p>`);
  content.addEventListener('change', (e) => {
    const input = /** @type {HTMLInputElement} */ (e.target);
    const id = input.dataset.layer;
    if (!id) return;
    /** @type {any} */ (layerPrefs)[id] = input.checked;
    writeJson('ga-trout-layers', layerPrefs);
    applyLayers();
  });
  el('basemaps').addEventListener('click', (e) => {
    const b = /** @type {HTMLElement} */ (e.target).closest('button');
    if (!b?.dataset.basemap) return;
    layerPrefs.basemap = b.dataset.basemap;
    writeJson('ga-trout-layers', layerPrefs);
    applyBasemap();
    for (const other of el('basemaps').querySelectorAll('button')) other.classList.toggle('on', other === b);
  });
}
function applyLayers() {
  showLayer('streams', streamLayer);
  showLayer('stocked', stockedGroup);
  showRoutes();
  showLayer('land', landLayer);
  showLayer('gauges', gaugeGroup);
  showLayer('access', accessGroup);
  showLayer('pins', pinGroup);
  drawAccess();
}
el('btn-layers').addEventListener('click', showLayers);

// ---------- saved areas and menu ----------

const areas = createAreaStore(storage);
const canSaveOffline = 'caches' in window;


function showSaveArea() {
  const b = map.getBounds();
  const bounds = { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() };
  const plan = planArea(bounds, map.getZoom());
  const basemapId = layerPrefs.basemap in BASEMAPS ? layerPrefs.basemap : 'topo';
  const basemap = BASEMAPS[/** @type {keyof typeof BASEMAPS} */ (basemapId)];
  if (basemapId === 'lidar') return openSheet('<h2>Save this area</h2><p>The lidar map is drawn on request by USGS and cannot be saved for offline use. Switch to Topo or Satellite in Layers, then save.</p>');
  if (!canSaveOffline) return openSheet('<h2>Save this area</h2><p>This browser cannot store maps offline. Open the app from its https address and add it to your Home Screen.</p>');
  if (!plan.ok) return openSheet('<h2>Save this area</h2><p>This area is too big to save with enough detail. Zoom in until the stretch you plan to fish fills the screen, then try again.</p><div class="row"><button type="button" class="plain" id="back-menu">Back</button></div>'), el('back-menu').addEventListener('click', () => showMenu());
  openSheet(`<h2>Save this area</h2>
    <p>Saves the ${esc(basemap.label.toLowerCase())} map you see now so it works without signal. Streams, public land and access points already work offline everywhere.</p>
    <div class="card">About <b>${fmtMb(plan.bytes)}</b> · ${plan.tiles.length.toLocaleString()} map tiles${plan.maxZoom < 16 ? '<br><span class="small">A big area: the closest zoom levels are left out to stay under 60 MB. Zoom in first for full detail.</span>' : '<br><span class="small">Includes full detail.</span>'}</div>
    <h3>Name</h3><input type="text" id="area-name" maxlength="40" placeholder="e.g. Upper Toccoa">
    <div class="row"><button type="button" class="primary" id="area-save">Save for offline</button><button type="button" class="plain" id="back-menu">Cancel</button></div>
    <div id="area-progress"></div>`);
  el('back-menu').addEventListener('click', () => showMenu());
  el('area-save').addEventListener('click', async () => {
    const name = /** @type {HTMLInputElement} */ (el('area-name')).value.trim() || `Area saved ${new Date().toLocaleDateString()}`;
    /** @type {HTMLButtonElement} */ (el('area-save')).disabled = true;
    el('area-progress').innerHTML = '<progress id="area-bar" value="0" max="1"></progress><p class="small" id="area-count">Starting…</p><p class="small">Keep the app open until this finishes.</p>';
    const saved = areas.begin({ name, bounds, basemap: basemapId, minZoom: plan.minZoom, maxZoom: plan.maxZoom, tileCount: plan.tiles.length, bytes: plan.bytes });
    const mine = sheetToken;
    /** Shows the outcome in the menu, or as a brief message if another panel is open by now. @param {string} text */
    const report = (text) => (sheetToken === mine ? showMenu(text) : flash(text));
    const cache = await caches.open(saved.cacheName);
    let done = 0, failed = 0, bytes = 0;
    const queue = [...plan.tiles];
    const worker = async () => {
      for (let t = queue.pop(); t; t = queue.pop()) {
        const url = basemap.url(t);
        try {
          const res = await fetch(url, { mode: 'cors' });
          if (!res.ok) throw new Error(String(res.status));
          const blob = await res.blob();
          bytes += blob.size;
          await cache.put(url, new Response(blob, { headers: { 'content-type': blob.type || 'image/jpeg' } }));
        } catch { failed++; }
        done++;
        const bar = /** @type {HTMLProgressElement|null} */ (document.getElementById('area-bar'));
        if (bar) { bar.value = done / plan.tiles.length; el('area-count').textContent = `${done.toLocaleString()} of ${plan.tiles.length.toLocaleString()} tiles`; }
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    if (failed > plan.tiles.length * 0.1) {
      areas.remove(saved.id);
      await caches.delete(saved.cacheName);
      return report(`Could not save “${name}”: ${failed.toLocaleString()} of ${plan.tiles.length.toLocaleString()} tiles failed to download. Check your connection and try again.`);
    }
    areas.finish(saved.id, bytes);
    navigator.storage?.persist?.().catch(() => {});
    report(`Saved “${name}” (${fmtMb(bytes)})${failed ? `; ${failed} tiles were missing` : ''}.`);
  });
}

/** @param {string} [message] */
function showMenu(message) {
  const list = areas.list();
  const pinCount = pins.list().length;
  const content = openSheet(`<h2>Georgia Trout Map</h2>
    ${message ? `<div class="card">${esc(message)}</div>` : ''}
    <div class="row"><button type="button" class="primary" id="open-today">Where to fish today</button></div>
    <div class="row"><button type="button" class="plain" id="open-stocking">Stocking</button><button type="button" class="plain" id="open-search">Search</button></div>
    <h3>Offline areas</h3>
    ${list.length ? list.map((a) => `<div class="card"><div class="row"><div class="grow"><b>${esc(a.name)}</b><br><span class="small">${fmtMb(a.bytes)} · saved ${new Date(a.date).toLocaleDateString()}</span></div><button type="button" class="plain" data-open="${a.id}">Open</button><button type="button" class="plain danger" data-delete="${a.id}">Delete</button></div></div>`).join('') : '<p class="small">No areas saved. Move the map to where you will fish, then save it so the map works without signal.</p>'}
    <div class="row"><button type="button" class="primary" id="save-area">Save the area on screen</button></div>
    <h3>My pins</h3>
    <p class="small">${pinCount} pin${pinCount === 1 ? '' : 's'} on this phone. They are not stored anywhere else, so keep a backup.</p>
    <div class="row"><button type="button" class="plain" id="pins-backup" ${pinCount ? '' : 'disabled'}>Back up my pins</button><button type="button" class="plain" id="pins-restore">Restore from backup</button></div>
    <h3>About the data</h3>
    <p class="small">Trout streams, public land and access points: Georgia DNR Wildlife Resources Division, copied ${esc(meta.snapshotDate ?? 'at build time')}. Forest roads and trails: US Forest Service, same date. Stocking: Georgia DNR, live${stockedAt ? `, last read ${ago(stockedAt)}` : ''}. Rain: USGS rain gauges, daily totals. Forecast: National Weather Service. Gauges: USGS Water Data, live${readingsAt ? `, last read ${ago(readingsAt)}` : ''}. Basemap: USGS The National Map. Private land ownership is not shown; Georgia has no public statewide parcel map.</p>
    <div class="row"><button type="button" class="plain" id="refresh">Refresh gauge readings</button></div>
    ${notice}`);
  el('save-area').addEventListener('click', showSaveArea);
  el('open-today').addEventListener('click', showToday);
  el('open-stocking').addEventListener('click', showStockingList);
  el('open-search').addEventListener('click', openSearch);
  el('pins-backup').addEventListener('click', backupPins);
  el('pins-restore').addEventListener('click', () => el('restore-file').click());
  el('refresh').addEventListener('click', async () => { const mine = sheetToken; await loadReadings(); if (sheetToken === mine) showMenu(navigator.onLine && readingsAt && Date.now() - readingsAt < 60000 ? 'Gauge readings refreshed.' : 'Could not reach USGS. Showing the last readings.'); });
  content.addEventListener('click', async (e) => {
    const b = /** @type {HTMLElement} */ (e.target).closest('button');
    if (!b) return;
    const area = list.find((a) => a.id === (b.dataset.open ?? b.dataset.delete));
    if (!area) return;
    if (b.dataset.open) {
      closeSheet();
      if (area.basemap && area.basemap in BASEMAPS && area.basemap !== layerPrefs.basemap) {
        layerPrefs.basemap = area.basemap;
        writeJson('ga-trout-layers', layerPrefs);
        applyBasemap();
      }
      // Never open below the zoom that was saved, or the map would be blank offline.
      const box = L.latLngBounds([area.bounds.south, area.bounds.west], [area.bounds.north, area.bounds.east]);
      map.setView(box.getCenter(), Math.max(map.getBoundsZoom(box), area.minZoom));
    } else if (b.dataset.armed) {
      if (canSaveOffline) await caches.delete(area.cacheName);
      areas.remove(area.id);
      showMenu(`Deleted “${area.name}”.`);
    } else {
      b.dataset.armed = '1';
      b.textContent = 'Tap again';
    }
  });
}
el('btn-menu').addEventListener('click', () => showMenu());

// ---------- filters ----------

/** @type {import('./filters.js').FilterId[]} */
let activeFilters = readJson('ga-trout-filters', []).filter((/** @type {string} */ id) => FILTERS.some((f) => f.id === id));
/** Straight-line miles the filter keeps streams within; 0 is any distance. @type {number} */
let filterMiles = [25, 50, 100].includes(readJson('ga-trout-filter-miles', 0)) ? readJson('ga-trout-filter-miles', 0) : 0;
/** Where that distance is measured from, fixed when the filter is set. @type {{lat: number, lon: number}|null} */
let filterFrom = readJson('ga-trout-filter-from', null);
const filtersOn = () => activeFilters.length > 0 || filterMiles > 0;
/** The matching streams, nearest first; the numbered ones have a pin. @type {{piece: {name: string, basin: string, mid: {lat: number, lon: number}, f: any}, miles: number, number: number|null}[]} */
let matchList = [];
const matchGroup = L.layerGroup().addTo(map);
/** What does not change about a stream piece: where it is and which gauge speaks for it. @type {Map<any, {mid: {lat: number, lon: number}, samples: {lat: number, lon: number}[], gauge: {gauge: {id: string}, relation: string}|null, version: number}>} */
const streamFixed = new Map();
const CONDITION_WORDS = { good: 'Good conditions now', low: 'Flow below normal', high: 'Flow above normal', warm: 'Water too warm for trout', unknown: '' };

/** @param {any} f  a stream piece from the snapshot */
function fixedFacts(f) {
  let fixed = streamFixed.get(f);
  if (!fixed) {
    const line = f.geometry.type === 'MultiLineString' ? f.geometry.coordinates.flat() : f.geometry.coordinates;
    const at = (/** @type {number} */ t) => { const [lon, lat] = line[Math.min(line.length - 1, Math.floor(t * line.length))]; return { lat, lon }; };
    const mid = at(0.5);
    const made = { mid, samples: [at(0), at(0.25), mid, at(0.75), at(1)], gauge: null, version: -1 };
    streamFixed.set(f, made);
    fixed = made;
  }
  // A stream's gauge is the nearest one that is reporting, so it is picked again when that set changes.
  if (fixed.version !== liveVersion) {
    fixed.gauge = streamGauge(fixed.mid, { name: f.properties.Name ?? '', basin: f.properties.Basin ?? '' }, liveGauges);
    fixed.version = liveVersion;
  }
  return fixed;
}

/** @param {{gauge: {id: string}, relation: string}|null} near */
const conditionsAt = (near) => conditions(near && { relation: near.relation, flowCfs: readings.get(near.gauge.id)?.flowCfs, normals: normalsToday(near.gauge.id), waterTempF: readings.get(near.gauge.id)?.waterTempF });

/** The latest stocking on a stream piece, if DNR lists one. @param {any} f */
function stockedHit(f) {
  const fixed = fixedFacts(f);
  /** @type {import('./stocking.js').StockedStretch|null} */
  let hit = null;
  for (const p of fixed.samples) {
    const near = stocked.filter((st) => st.lines.some((l) => l.some(([lon, lat]) => Math.abs(lat - p.lat) < 0.02 && Math.abs(lon - p.lon) < 0.02)));
    const found = near.length ? stockedNear(p, near) : null;
    if (found && (!hit || found.daysAgo < hit.daysAgo)) hit = found;
  }
  return hit;
}

/** @param {any} f @returns {import('./filters.js').StreamFacts} */
function streamFacts(f) {
  const fixed = fixedFacts(f);
  const hit = stockedHit(f);
  return { stocked: hit?.recency ?? null, weekends: hit?.weekends ?? null, conditions: conditionsAt(fixed.gauge), hasNotes: !!streamNotes.for(f.properties.Name ?? '', f.properties.Basin ?? ''), quiet: streamNotes.for(f.properties.Name ?? '', f.properties.Basin ?? '')?.quiet === true, kind: f.properties.kind };
}

/** Stream pieces that pass the chosen filters. @type {Set<any>} */
let filtered = new Set();

/** Colours every stream for the current map view. */
function restyleStreams() {
  for (const [f, layer] of streamLayers) {
    layer.setStyle({ color: streamLook(mapView, f.properties.kind, mapView === 'conditions' ? conditionsAt(fixedFacts(f).gauge) : 'unknown').color });
  }
}

/** Switches the map between the rules, conditions and access views. @param {import('./views.js').ViewId} view */
function setView(view) {
  mapView = view;
  writeJson('ga-trout-mapview', view);
  for (const b of el('views').querySelectorAll('button')) {
    b.classList.toggle('on', b.dataset.view === view);
    b.setAttribute('aria-pressed', String(b.dataset.view === view));
  }
  document.body.dataset.view = view;
  restyleStreams();
  streamLayer?.setStyle({ weight: streamWeight() });
  selectedStream?.setStyle({ weight: selectedWeight() + 4 });
  landLayer?.setStyle({ fillOpacity: landFill(), weight: view === 'access' ? 2 : 1 });
  applyLayers();
}
el('views').innerHTML = VIEWS.map((v) => `<button type="button" data-view="${v.id}">${v.label}</button>`).join('');
el('views').addEventListener('click', (e) => {
  const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('button[data-view]'));
  if (b) setView(/** @type {import('./views.js').ViewId} */ (b.dataset.view));
});

/** Picks out the streams that pass the chosen filters and fades the rest. */
function applyFilters() {
  const on = filtersOn();
  filtering = on;
  showLayer('gauges', gaugeGroup);
  el('btn-filter').classList.toggle('on', on);
  filtered = new Set();
  for (const [f, layer] of streamLayers) {
    const pass = !on || matches(activeFilters, { ...streamFacts(f), miles: filterMiles && filterFrom ? distanceMiles(filterFrom, fixedFacts(f).mid) : 0 }, filterMiles);
    if (pass && on) filtered.add(f);
    // Streams that do not match leave the map, so the ones that do are easy to find.
    if (pass && !streamLayer?.hasLayer(layer)) streamLayer?.addLayer(layer);
    if (!pass) streamLayer?.removeLayer(layer);
  }
  streamLayer?.setStyle({ weight: streamWeight() });
  const at = meMarker ? meMarker.getLatLng() : map.getCenter();
  const from = filterMiles && filterFrom ? filterFrom : { lat: at.lat, lon: at.lng };
  matchList = on ? listMatches([...filtered].map((f) => ({ name: f.properties.Name, basin: f.properties.Basin, mid: fixedFacts(f).mid, f })), from) : [];
  matchGroup.clearLayers();
  for (const m of matchList) {
    if (m.number === null) break;
    const pin = L.marker([m.piece.mid.lat, m.piece.mid.lon], {
      icon: L.divIcon({ className: 'match-pin', html: `<span><b>${m.number}</b></span>`, iconSize: [32, 40], iconAnchor: [16, 40] }),
      title: m.piece.name, alt: `${m.number}: ${m.piece.name}`, zIndexOffset: 600, bubblingMouseEvents: false,
    });
    pin.on('click', () => jumpToStream(m.piece.f));
    matchGroup.addLayer(pin);
  }
  el('match-bar').hidden = !on;
  el('match-list').textContent = `${matchList.length} ${matchList.length === 1 ? 'stream matches' : 'streams match'} · List`;
}

/** Zooms the map to take in every pinned match, clear of the bars and any open panel. */
function fitMatches() {
  const pinned = matchList.filter((m) => m.number !== null);
  if (!pinned.length) return;
  following = false;
  el('btn-locate').classList.remove('on');
  const below = sheet.hidden ? 100 : sheet.offsetHeight + 24;
  map.fitBounds(L.latLngBounds(pinned.map((m) => [m.piece.mid.lat, m.piece.mid.lon])), { paddingTopLeft: [36, 170], paddingBottomRight: [36, below], maxZoom: 13, animate: false });
}

function clearFilters() {
  activeFilters = []; filterMiles = 0; filterFrom = null;
  writeJson('ga-trout-filters', activeFilters); writeJson('ga-trout-filter-miles', 0); writeJson('ga-trout-filter-from', null);
  applyFilters();
}

const milesText = (/** @type {number} */ miles) => `${miles < 10 ? miles.toFixed(1) : Math.round(miles)} mi`;

/** The list of matching streams, numbered like their pins. */
function showMatches() {
  const shown = matchList.slice(0, 60);
  const pinned = matchList.filter((m) => m.number !== null).length;
  const chosen = [...FILTERS.filter((f) => activeFilters.includes(f.id)).map((f) => f.label), ...(filterMiles ? [`within ${filterMiles} mi`] : [])];
  const content = openSheet(`<h2>${matchList.length} ${matchList.length === 1 ? 'stream matches' : 'streams match'}</h2>
    <p class="small">${esc(chosen.join(' · '))}</p>
    ${shown.map((m, i) => `<button type="button" class="card match" data-match="${i}"><span class="match-no${m.number === null ? ' none' : ''}" aria-hidden="true">${m.number ?? ''}</span><span><b>${esc(m.piece.name)}</b><br><span class="small">${esc(m.piece.basin)} basin · ${milesText(m.miles)} ${filterMiles || meMarker ? 'from you' : 'from map centre'}</span></span></button>`).join('')}
    ${matchList.length ? '' : '<p class="small">Nothing matches right now.</p>'}
    ${matchList.length > pinned ? `<p class="small">Pins mark the nearest ${pinned}${matchList.length > shown.length ? `; the list shows the nearest ${shown.length}` : ''}. Every matching stream is drawn on the map.</p>` : ''}
    <div class="row"><button type="button" class="plain" id="fit-matches">Show all on map</button><button type="button" class="plain" id="change-filters">Change filters</button><button type="button" class="plain" id="clear-filters">Clear filters</button></div>`);
  // A shorter panel, so the pins stay in view above the list.
  sheet.classList.add('short');
  content.addEventListener('click', (e) => {
    const target = /** @type {HTMLElement} */ (e.target);
    if (target.closest('#fit-matches')) { fitMatches(); return; }
    if (target.closest('#change-filters')) { showFilters(); return; }
    if (target.closest('#clear-filters')) { clearFilters(); showFilters(); return; }
    const row = /** @type {HTMLElement|null} */ (target.closest('button[data-match]'));
    if (row) jumpToStream(shown[Number(row.dataset.match)].piece.f);
  });
}
el('match-list').addEventListener('click', showMatches);
el('match-clear').addEventListener('click', clearFilters);

function showFilters() {
  const content = openSheet(`<h2>Filter streams</h2>
    <div class="row"><button type="button" class="primary" id="filters-today">Where to fish today</button></div>
    <p class="small">Streams that pass every ticked filter get a numbered pin and a heavier line; the rest leave the map until you clear the filter. Gauges show again once you zoom in.</p>
    ${FILTERS.map((f) => `<label class="check"><input type="checkbox" data-filter="${f.id}" ${activeFilters.includes(f.id) ? 'checked' : ''}>${f.label}</label>`).join('')}
    <h3>Distance</h3>
    <div class="drives">${[0, 25, 50, 100].map((m) => `<button type="button" class="drive ${m === filterMiles ? 'on' : ''}" data-miles="${m}">${m ? `${m} mi` : 'Any'}</button>`).join('')}</div>
    <p class="small">Straight-line miles from ${meMarker ? 'you' : 'the middle of the map'}, measured when you pick. Road miles are longer, often by a third or more in the mountains.</p>
    ${filtersOn() ? `<h3>${matchList.length} ${matchList.length === 1 ? 'stream matches' : 'streams match'}</h3>
      <div class="row">${matchList.length ? '<button type="button" class="primary" id="show-matches">See the list</button>' : ''}<button type="button" class="plain" id="clear-filters">Clear filters</button></div>
      ${matchList.length ? '' : '<p class="small">Nothing matches right now.</p>'}` : ''}
    <p class="notice">Weekends since stocking is a rough guide to fishing pressure, not a count of anglers. Little-known creeks are 15 small streams the research found little written about. Good conditions means the gauge for the stream (on it, or the nearest in the same river basin) reads within its normal range for today, and under 68°F where it reports water temperature. Many small streams have no such gauge and never match. Stocking comes from Georgia DNR's stocked-streams layer${stockedAt ? `, read ${ago(stockedAt)}` : ''}; readings${readingsAt ? ` from ${ago(readingsAt)}` : ' not loaded yet'}.</p>`);
  content.addEventListener('change', (e) => {
    const id = /** @type {import('./filters.js').FilterId|undefined} */ (/** @type {HTMLInputElement} */ (e.target).dataset.filter);
    if (!id) return;
    activeFilters = /** @type {HTMLInputElement} */ (e.target).checked ? [...activeFilters, id] : activeFilters.filter((x) => x !== id);
    writeJson('ga-trout-filters', activeFilters);
    applyFilters();
    showFilters();
    fitMatches();
  });
  content.addEventListener('click', (e) => {
    const target = /** @type {HTMLElement} */ (e.target);
    if (target.closest('#filters-today')) { showToday(); return; }
    const far = /** @type {HTMLElement|null} */ (target.closest('button[data-miles]'));
    if (far) {
      filterMiles = Number(far.dataset.miles);
      const at = meMarker ? meMarker.getLatLng() : map.getCenter();
      filterFrom = filterMiles ? { lat: at.lat, lon: at.lng } : null;
      writeJson('ga-trout-filter-miles', filterMiles);
      writeJson('ga-trout-filter-from', filterFrom);
      applyFilters();
      showFilters();
      fitMatches();
      return;
    }
    if (target.closest('#clear-filters')) { clearFilters(); showFilters(); return; }
    if (target.closest('#show-matches')) { showMatches(); fitMatches(); return; }
  });
}
el('btn-filter').addEventListener('click', showFilters);

/** Moves the map to a stream piece and opens its card. @param {any} f */
function jumpToStream(f) {
  const mid = fixedFacts(f).mid;
  following = false;
  el('btn-locate').classList.remove('on');
  map.setView([mid.lat, mid.lon], Math.max(map.getZoom(), 13), { animate: false });
  if (!layerPrefs.streams) { layerPrefs.streams = true; writeJson('ga-trout-layers', layerPrefs); applyLayers(); }
  const line = streamLayers.get(f);
  if (line && !streamLayer?.hasLayer(line)) streamLayer?.addLayer(line);
  selectStream(line ?? null);
  showStream(f.properties, mid);
}

// ---------- weather ----------

/** @type {import('./weather.js').RainGauge[]} */ let rain = [];
/** @type {number|null} */ let rainAt = null;

function restoreCachedRain() {
  const cached = readJson('ga-trout-rain', null);
  if (!Array.isArray(cached?.data)) return;
  rain = cached.data;
  rainAt = cached.t;
}

async function loadRain() {
  try {
    const fresh = parseRain(await getJson(RAIN_URL));
    if (!fresh.length) throw new Error('no rain gauges');
    rain = fresh;
    rainAt = Date.now();
    writeJson('ga-trout-rain', { t: rainAt, data: rain });
  } catch { /* offline or USGS unavailable: keep the last copy */ }
}

const shortDay = (/** @type {string} */ date) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** Rain over the last few days at the nearest rain gauge. @param {{lat: number, lon: number}} point */
function rainHtml(point) {
  const near = rainNear(point, rain);
  if (!near) return `<p class="small">${rain.length ? 'No rain gauge within 19 miles.' : 'Recent rain not loaded yet.'}</p>`;
  const wet = near.days.filter((d) => d.inches >= 0.01);
  return `<p>Rain, ${esc(shortDay(near.from))} to ${esc(shortDay(near.to))}: <b>${near.inches ? `${near.inches.toFixed(2)} in` : 'none'}</b>${wet.length && near.days.length > 1 ? ` <span class="small">(${wet.map((d) => `${esc(shortDay(d.date))} ${d.inches.toFixed(2)}`).join(', ')})</span>` : ''}<br>
    <span class="small">USGS rain gauge ${(near.km / 1.609344).toFixed(near.km < 16 ? 1 : 0)} mi away${rainAt ? `, read ${ago(rainAt)}` : ''}. Today's rain is not counted yet.</span></p>`;
}

/** Forecasts already fetched, by rounded position. @type {Record<string, {t: number, place: string, periods: import('./weather.js').ForecastPeriod[]}>} */
const forecasts = readJson('ga-trout-forecasts', {});

/** @param {{lat: number, lon: number}} point */
async function forecastFor(point) {
  const key = `${point.lat.toFixed(1)},${point.lon.toFixed(1)}`;
  const had = forecasts[key];
  if (had && Date.now() - had.t < WEATHER_MAX_AGE_MS) return had;
  try {
    const spot = await getJson(`${NWS}/points/${point.lat.toFixed(4)},${point.lon.toFixed(4)}`);
    const url = forecastUrl(spot);
    if (!url) throw new Error('no forecast address');
    const periods = parseForecast(await getJson(url), 4);
    if (!periods.length) throw new Error('empty forecast');
    const place = spot?.properties?.relativeLocation?.properties?.city;
    forecasts[key] = { t: Date.now(), place: typeof place === 'string' ? place : '', periods };
    // Keep only the newest few so storage does not fill up.
    for (const old of Object.keys(forecasts).sort((a, b) => forecasts[b].t - forecasts[a].t).slice(12)) delete forecasts[old];
    writeJson('ga-trout-forecasts', forecasts);
    return forecasts[key];
  } catch {
    return had ?? null;
  }
}

/** Fills the forecast into the open stream card. @param {{lat: number, lon: number}} point */
async function fillForecast(point) {
  const mine = sheetToken;
  const f = await forecastFor(point);
  const box = document.getElementById('forecast');
  if (sheetToken !== mine || !box) return;
  box.innerHTML = f
    ? `<div class="forecast">${f.periods.map((p) => `<div><b>${esc(p.name)}</b><span>${p.tempF === null ? '' : `${p.daytime ? 'High' : 'Low'} ${p.tempF}°F`}</span><span>${esc(p.summary)}${p.rainChance ? ` · ${p.rainChance}% rain` : ''}</span></div>`).join('')}</div>
      <p class="small">National Weather Service forecast${f.place ? ` near ${esc(f.place)}` : ''}, read ${ago(f.t)}.</p>`
    : '<p class="small">The forecast needs a connection.</p>';
}

// ---------- where to fish today ----------

const DRIVES = [25, 50, 100, 0];
/** Straight-line miles to look within; 0 means anywhere. @type {number} */
let driveMiles = DRIVES.includes(readJson('ga-trout-drive', 50)) ? readJson('ga-trout-drive', 50) : 50;
const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function showToday() {
  const here = meMarker ? meMarker.getLatLng() : map.getCenter();
  /** @type {Map<string, any>} */
  const pieces = new Map();
  /** @type {import('./today.js').Candidate[]} */
  const candidates = [];
  for (const f of streamLayers.keys()) {
    if (!f.properties.Name) continue;
    const fixed = fixedFacts(f);
    const miles = distanceMiles({ lat: here.lat, lon: here.lng }, fixed.mid);
    if (driveMiles && miles > driveMiles) continue;
    const hit = stockedHit(f);
    const miles1 = Math.round(miles * 10) / 10;
    pieces.set(`${f.properties.Name}|${f.properties.Basin}|${miles1}`, f);
    candidates.push({ name: f.properties.Name, basin: f.properties.Basin ?? '', miles: miles1, stocked: hit && { daysAgo: hit.daysAgo, weekends: hit.weekends }, conditions: conditionsAt(fixed.gauge), kind: f.properties.kind, hasNotes: !!streamNotes.for(f.properties.Name, f.properties.Basin ?? ''), rainInches: rainNear(fixed.mid, rain)?.inches ?? null });
  }
  const ranked = rankStreams(candidates, { today: localDay(), maxMiles: driveMiles || Infinity }).slice(0, 15);
  const content = openSheet(`<h2>Where to fish today</h2>
    <p class="sub">Best bets ${driveMiles ? `within ${driveMiles} miles of` : 'anywhere, nearest to'} ${meMarker ? 'you' : 'the middle of the map'}</p>
    <div class="drives">${DRIVES.map((m) => `<button type="button" class="drive ${m === driveMiles ? 'on' : ''}" data-drive="${m}">${m ? `${m} mi` : 'Any'}</button>`).join('')}</div>
    ${ranked.map((r, i) => `<button type="button" class="card" data-today="${i}"><b>${i + 1}. ${esc(r.name)}</b> <span class="small">· ${r.miles < 10 ? r.miles.toFixed(1) : Math.round(r.miles)} mi</span><br><span class="small">${r.reasons.map(esc).join(' · ')}</span></button>`).join('')}
    ${ranked.length ? '' : '<p class="small">Nothing stands out in this range today. Try a longer drive.</p>'}
    <p class="notice">A rough ranking, not a promise. It favours recent stocking with few weekends since, delayed-harvest water in season, and flow near normal on the stream's gauge; it marks down ungauged streams after an inch or more of rain and leaves out water of 68°F or warmer. Miles are in a straight line, not by road. ${meMarker ? '' : 'Tap the locate button first to rank from where you are. '}Stocking${stockedAt ? ` read ${ago(stockedAt)}` : ' not loaded'}; gauges${readingsAt ? ` ${ago(readingsAt)}` : ' not loaded'}; rain${rainAt ? ` ${ago(rainAt)}` : ' not loaded'}.</p>`);
  content.addEventListener('click', (e) => {
    const target = /** @type {HTMLElement} */ (e.target);
    const chip = /** @type {HTMLElement|null} */ (target.closest('button[data-drive]'));
    if (chip) { driveMiles = Number(chip.dataset.drive); writeJson('ga-trout-drive', driveMiles); showToday(); return; }
    const b = /** @type {HTMLElement|null} */ (target.closest('button[data-today]'));
    const pick = b && ranked[Number(b.dataset.today)];
    const f = pick && pieces.get(`${pick.name}|${pick.basin}|${pick.miles}`);
    if (f) jumpToStream(f);
  });
}

// ---------- search ----------

/** @type {ReturnType<typeof createSearch>|null} */ let search = null;
/** @type {import('./search.js').SearchResult[]} */ let searchResults = [];
const searchPanel = el('search');
const searchInput = /** @type {HTMLInputElement} */ (el('search-input'));
const KIND_HEADINGS = { stream: 'Trout streams', land: 'Public land', access: 'Access points', road: 'Forest roads', trail: 'Forest trails', gauge: 'Stream gauges', pin: 'My pins' };

function openSearch() {
  closeSheet();
  setPinModeOff();
  searchPanel.hidden = false;
  el('tools').hidden = true;
  searchInput.focus();
  runSearch();
}
function closeSearch() {
  searchPanel.hidden = true;
  el('tools').hidden = false;
  searchInput.blur();
}
function runSearch() {
  const box = el('search-results');
  const q = searchInput.value.trim();
  if (!search) { box.innerHTML = '<p class="small">The map data is still loading.</p>'; return; }
  if (q.length < 2) { searchResults = []; box.innerHTML = '<p class="small">Type a river, creek, WMA, park, boat ramp, forest road, trail or gauge name.</p>'; return; }
  // Nearest first: from your position if it is known, otherwise from the middle of the map.
  const here = meMarker ? meMarker.getLatLng() : map.getCenter();
  searchResults = search(q, { lat: here.lat, lon: here.lng }).filter((r) => r.kind !== 'gauge' || !gaugeSilent(readings.get(r.ref.id), readingsAt));
  if (!searchResults.length) { box.innerHTML = `<p class="small">Nothing found for “${esc(q)}”. Search looks at names only: trout streams, public land, access points, forest roads and trails, gauges and your pins.</p>`; return; }
  let html = '', kind = '';
  searchResults.forEach((r, i) => {
    if (r.kind !== kind) { kind = r.kind; html += `<h3>${KIND_HEADINGS[r.kind]}</h3>`; }
    const miles = distanceMiles({ lat: here.lat, lon: here.lng }, r.center);
    html += `<button type="button" class="card" data-result="${i}"><b>${esc(r.title)}</b><br><span class="small">${esc(r.subtitle)} · ${miles < 10 ? miles.toFixed(1) : Math.round(miles)} mi ${meMarker ? 'from you' : 'from map centre'}</span></button>`;
  });
  box.innerHTML = html;
  box.scrollTop = 0;
}
/** @param {{lat: number, lon: number}} a @param {{lat: number, lon: number}} b */
const distanceMiles = (a, b) => map.distance([a.lat, a.lon], [b.lat, b.lon]) / 1609.344;

/** Takes the map to a search result and opens its details. @param {import('./search.js').SearchResult} r */
function goTo(r) {
  closeSearch();
  following = false;
  el('btn-locate').classList.remove('on');
  const at = /** @type {[number, number]} */ ([r.center.lat, r.center.lon]);
  if (r.bounds) map.fitBounds([[r.bounds.south, r.bounds.west], [r.bounds.north, r.bounds.east]], { animate: false, maxZoom: 15, padding: [30, 30] });
  /** Turns a layer on if a result needs it. @param {string} id */
  const need = (id) => {
    if (/** @type {any} */ (layerPrefs)[id]) return;
    /** @type {any} */ (layerPrefs)[id] = true;
    writeJson('ga-trout-layers', layerPrefs);
    applyLayers();
  };
  if (r.kind === 'stream') {
    need('streams');
    selectStream(streamLayers.get(r.ref) ?? null);
    showStream(r.ref.properties, r.center);
  } else if (r.kind === 'land') {
    need('land');
    selectStream(null);
    showLand(r.ref);
  } else if (r.kind === 'access') {
    need('access');
    map.setView(at, Math.max(map.getZoom(), 15), { animate: false });
    showAccess(r.ref.properties, r.center);
  } else if (r.kind === 'road' || r.kind === 'trail') {
    const layerKind = routeKind(r.ref.properties);
    need(layerKind === 'road' ? 'roads' : layerKind === 'closed' ? 'closedRoads' : 'trails');
    if (map.getZoom() < ROUTES_MIN_ZOOM) map.setView(at, ROUTES_MIN_ZOOM, { animate: false });
    showRoutes();
    const weight = ROUTE_WEIGHT[layerKind];
    selectStream(routeLayers.get(r.ref) ?? null, () => weight);
    showRoute(r.ref.properties, r.center);
  } else if (r.kind === 'gauge') {
    need('gauges');
    map.setView(at, Math.max(map.getZoom(), 13), { animate: false });
    showGauge(r.ref);
  } else {
    need('pins');
    map.setView(at, Math.max(map.getZoom(), 15), { animate: false });
    showPin(r.ref.id);
  }
}

el('btn-search').addEventListener('click', openSearch);
el('search-close').addEventListener('click', closeSearch);
searchInput.addEventListener('input', runSearch);
el('search-form').addEventListener('submit', (e) => { e.preventDefault(); searchInput.blur(); });
el('search-results').addEventListener('click', (e) => {
  const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('button[data-result]'));
  const r = b && searchResults[Number(b.dataset.result)];
  if (r) goTo(r);
});

// ---------- start ----------

// A save interrupted by the phone locking or the app closing is thrown away, not shown as saved.
for (const stale of areas.unfinished()) {
  areas.remove(stale.id);
  if (canSaveOffline) caches.delete(stale.cacheName).catch(() => {});
}

showLayer('pins', pinGroup);
drawPins();
restoreCachedReadings();
restoreCachedStocked();
restoreCachedRain();
loadRain();
loadSnapshot().then(() => { setView(mapView); paintGauges(); updateStatus(); applyFilters(); loadReadings().then(() => { if (filtersOn()) applyFilters(); }); loadStocked(); }).catch(() => flash('Could not load the map data. Check your connection and reopen the app.'));

window.addEventListener('online', () => { updateStatus(); loadReadings(); loadStocked(); loadRain(); });
window.addEventListener('offline', updateStatus);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (readingsAt === null || Date.now() - readingsAt > READINGS_MAX_AGE_MS) loadReadings();
  if (stockedAt === null || Date.now() - stockedAt > STOCKED_MAX_AGE_MS) loadStocked(); else drawStocked();
  if (rainAt === null || Date.now() - rainAt > WEATHER_MAX_AGE_MS) loadRain();
});
setInterval(() => { if (document.visibilityState === 'visible') loadReadings(); }, READINGS_MAX_AGE_MS);

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
