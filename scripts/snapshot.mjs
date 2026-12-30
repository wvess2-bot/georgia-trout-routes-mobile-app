// Snapshot: pulls the statewide public layers from their feeds into data/ so the app has them offline.
// Run with: node scripts/snapshot.mjs
import { mkdir, writeFile } from 'node:fs/promises';
import { parseNormals } from '../src/gauges.js';
import { simplify } from '../src/routes.js';

const DNR = 'https://services6.arcgis.com/9QlSLDqa0P1cHLhu/arcgis/rest/services';
const USGS = 'https://api.waterdata.usgs.gov';
const USFS = 'https://apps.fs.usda.gov/arcx/rest/services/EDW';
// The Chattahoochee-Oconee National Forest, the only national forest in Georgia.
const GEORGIA_FOREST = "admin_org LIKE '0803%'";
// Roads and trails are thinned to about 5 m, which a phone map cannot tell from the original.
const ROUTE_TOLERANCE = 0.00005;
// Georgia, with a little of the neighbouring states so border rivers keep their gauges.
const GEORGIA_BBOX = '-85.7,30.3,-80.7,35.1';
// Gauges north of this latitude get their normal-flow percentiles packed into the app.
const TROUT_COUNTRY_SOUTH = 33.9;
const OUT = new URL('../data/', import.meta.url);

/** @param {string} url */
async function getJson(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      const json = await res.json();
      if (json.error) throw new Error(JSON.stringify(json.error));
      return json;
    } catch (e) {
      if (i >= tries) throw new Error(`${url}\n  ${e}`);
      await new Promise((r) => setTimeout(r, 2000 * i));
    }
  }
}

/** All features of an ArcGIS layer as GeoJSON, following paging. */
async function arcgisLayer(/** @type {string} */ layerUrl, /** @type {string} */ outFields, where = '1=1') {
  const features = [];
  for (let offset = 0; ; ) {
    const q = new URLSearchParams({ where, outFields, outSR: '4326', f: 'geojson', geometryPrecision: '5', orderByFields: outFields.split(',')[0], resultOffset: String(offset), resultRecordCount: '1000' });
    const page = await getJson(`${layerUrl}/query?${q}`);
    features.push(...page.features);
    if (!page.features.length || !(page.exceededTransferLimit ?? page.properties?.exceededTransferLimit)) break;
    offset += page.features.length;
  }
  return features;
}

/** All features of a USGS OGC collection, following "next" links. */
async function usgsItems(/** @type {string} */ url) {
  const features = [];
  for (let next = url; next; ) {
    const page = await getJson(next);
    features.push(...page.features);
    next = page.links?.find((/** @type {any} */ l) => l.rel === 'next')?.href;
  }
  return features;
}

/** @param {string} name @param {any} value */
async function write(name, value) {
  const text = JSON.stringify(value);
  await writeFile(new URL(name, OUT), text);
  console.log(`${name}: ${(text.length / 1024).toFixed(0)} KB`);
}
const collection = (/** @type {any[]} */ features) => ({ type: 'FeatureCollection', features });
const strip = (/** @type {any} */ f, /** @type {Record<string, any>} */ properties) => ({ type: 'Feature', properties, geometry: f.geometry });

await mkdir(OUT, { recursive: true });

// Trout streams.
const streams = await arcgisLayer(`${DNR}/Trout_Fishing/FeatureServer/1`, 'OBJECTID,Name,Basin,Spec_Reg,Regs,Delay_har,Hvy_stock');
// The Trout_Stream layer only links to the regulations; DNR's wording for each special-regulation
// stretch is in the Special_Regulations layer, which repeats the same geometries.
const special = await arcgisLayer(`${DNR}/Trout_Fishing/FeatureServer/3`, 'OBJECTID,Name,Regs');
const firstPoint = (/** @type {any} */ g) => JSON.stringify(g?.type === 'MultiLineString' ? g.coordinates[0][0] : g?.coordinates[0]);
const wording = new Map(special.map((f) => [`${f.properties.Name}|${firstPoint(f.geometry)}`, String(f.properties.Regs ?? '').trim()]));
let worded = 0;
await write('trout-streams.geojson', collection(streams.map((f) => {
  const { OBJECTID, ...props } = f.properties;
  const text = wording.get(`${props.Name}|${firstPoint(f.geometry)}`);
  if (text) { props.RegsText = text; worded++; }
  return strip(f, props);
})));
console.log(`  regulation wording matched for ${worded} of ${streams.filter((f) => f.properties.Spec_Reg === 'Yes').length} special-regulation stretches`);

// Public land: DNR lands and National Forest, as shown on DNR's own trout map.
const dnrLands = await arcgisLayer(`${DNR}/Trout_Fishing/FeatureServer/6`, 'OBJECTID,MANAGING_A,NAME,Type,Link');
const forest = await arcgisLayer(`${DNR}/Trout_Fishing/FeatureServer/7`, 'OBJECTID,MANAGING_A,NAME,Link');
await write('land.geojson', collection([...forest, ...dnrLands].map((f) => {
  const { OBJECTID, ...props } = f.properties;
  return strip(f, props);
})));

// Access points.
const ramps = await arcgisLayer(`${DNR}/WRD_Water_Access_Points/FeatureServer/0`, 'FID,Name,Waterbody,WaterType,County,RampType,Fee,Parking,Status,BankFish,CanoeAcc');
const ada = await arcgisLayer(`${DNR}/Trout_Fishing/FeatureServer/0`, 'OBJECTID,Type,Directions,Location');
const parking = await arcgisLayer(`${DNR}/WRD_WMA_Public/FeatureServer/8`, 'OBJECTID,PropName,Name,Surface,Comments');
// Forest Service trailheads, campgrounds and day-use sites: the places with parking in the national forest.
// Shooting ranges and trail shelters are left out, as are a few records the Forest Service has mapped outside Georgia.
const SITE_TYPES = { 'INTERPRETIVE VISITOR CENTER (MINOR)': 'Visitor site', 'INTERPRETIVE VISITOR CENTER (MAJOR)': 'Visitor centre', 'INFO SITE/FEE STATION': 'Information site', 'DOCUMENTARY SITE': 'Day-use site' };
const sites = (await arcgisLayer(`${USFS}/EDW_InfraRecreationSites_01/MapServer/0`, 'objectid,site_name,public_site_name,site_subtype,fee_charged,fee_description,usda_portal_url,restroom_availability', "managing_org LIKE '0803%'"))
  .filter((f) => f.geometry && f.geometry.coordinates[1] > 30.3 && f.geometry.coordinates[1] < 35.1 && f.properties.site_subtype !== 'TARGET RANGE' && !/SHELTER/i.test(f.properties.site_name ?? ''));
const sentence = (/** @type {string} */ t) => t.charAt(0) + t.slice(1).toLowerCase();
await write('access.geojson', collection([
  ...ramps.map((f) => { const { FID, ...p } = f.properties; return strip(f, { kind: 'ramp', ...p }); }),
  ...ada.map((f) => { const { OBJECTID, ...p } = f.properties; return strip(f, { kind: 'accessible', ...p }); }),
  ...sites.map((f) => {
    const p = f.properties;
    /** @type {Record<string, string>} */
    const props = { kind: 'forest-site', name: String(p.public_site_name || p.site_name).trim(), type: SITE_TYPES[/** @type {keyof typeof SITE_TYPES} */ (p.site_subtype)] ?? sentence(String(p.site_subtype)) };
    if (p.fee_charged) props.fee = p.fee_charged;
    if (p.fee_charged === 'Y' && p.fee_description && !/^no fees/i.test(p.fee_description)) props.feeText = String(p.fee_description).trim().slice(0, 300);
    if (p.restroom_availability && p.restroom_availability !== 'No') props.restroom = p.restroom_availability;
    if (p.usda_portal_url) props.url = p.usda_portal_url;
    return strip(f, props);
  }),
  ...parking.map((f) => { const { OBJECTID, ...p } = f.properties; return strip(f, { kind: 'wma-parking', ...p }); }),
]));

// Forest roads and trails, from the US Forest Service.
const thin = (/** @type {any} */ g) => (g.type === 'LineString'
  ? { type: g.type, coordinates: simplify(g.coordinates, ROUTE_TOLERANCE) }
  : { type: g.type, coordinates: g.coordinates.map((/** @type {number[][]} */ l) => simplify(l, ROUTE_TOLERANCE)) });
const roads = (await arcgisLayer(`${USFS}/EDW_RoadBasic_01/MapServer/0`, 'objectid,id,name,oper_maint_level,surface_type,gis_miles', GEORGIA_FOREST)).filter((f) => f.geometry);
// Roads the Forest Service lists as closed to motorized uses: often gated, and a way in on foot.
const closedRoads = (await arcgisLayer(`${USFS}/EDW_RoadBasic_01/MapServer/1`, 'objectid,id,name,oper_maint_level,surface_type,gis_miles', GEORGIA_FOREST)).filter((f) => f.geometry);
const trails = (await arcgisLayer(`${USFS}/EDW_TrailNFSPublish_01/MapServer/0`, 'objectid,trail_no,trail_name,trail_type,trail_surface,hiker_pedestrian_managed,pack_saddle_managed,bicycle_managed,motorcycle_managed,atv_managed,fourwd_managed,gis_miles', GEORGIA_FOREST)).filter((f) => f.geometry);
await write('routes.geojson', collection([
  ...roads.map((f) => { const { objectid, ...p } = f.properties; return { type: 'Feature', properties: { kind: 'road', ...p }, geometry: thin(f.geometry) }; }),
  ...closedRoads.map((f) => { const { objectid, ...p } = f.properties; return { type: 'Feature', properties: { kind: 'road', closed: true, ...p }, geometry: thin(f.geometry) }; }),
  ...trails.map((f) => {
    const { objectid, ...p } = f.properties;
    for (const k of Object.keys(p)) if (p[k] === null) delete p[k];
    return { type: 'Feature', properties: { kind: 'trail', ...p }, geometry: thin(f.geometry) };
  }),
]));

// Gauges that report flow, with their names.
const latest = await usgsItems(`${USGS}/ogcapi/v0/collections/latest-continuous/items?bbox=${GEORGIA_BBOX}&parameter_code=00060&limit=5000&properties=monitoring_location_id&f=json`);
const named = await usgsItems(`${USGS}/ogcapi/v0/collections/monitoring-locations/items?bbox=${GEORGIA_BBOX}&site_type_code=ST&limit=10000&properties=monitoring_location_name,hydrologic_unit_code&f=json`);
const names = new Map(named.map((f) => [f.id, f.properties.monitoring_location_name]));
// The hydrologic unit says which river basin a gauge is in.
const hucs = new Map(named.map((f) => [f.id, f.properties.hydrologic_unit_code]));
const round5 = (/** @type {number} */ n) => Math.round(n * 1e5) / 1e5;
const gauges = latest.filter((f) => f.geometry).map((f) => {
  const id = f.properties.monitoring_location_id;
  return { id, name: names.get(id) ?? id, huc: hucs.get(id) ?? undefined, lat: round5(f.geometry.coordinates[1]), lon: round5(f.geometry.coordinates[0]) };
}).sort((a, b) => a.id.localeCompare(b.id));
await write('gauges.json', gauges);

// Normal flow for every day of the year, for trout-country gauges.
/** @type {Record<string, Record<string, [number, number, number]>>} */
const normals = {};
const troutGauges = gauges.filter((g) => g.lat >= TROUT_COUNTRY_SOUTH);
for (const [i, g] of troutGauges.entries()) {
  const res = await getJson(`${USGS}/statistics/v0/observationNormals?monitoring_location_id=${g.id}&parameter_code=00060&start_date=01-01&end_date=12-31&computation_type=percentile`);
  const days = parseNormals(res);
  if (Object.keys(days).length) normals[g.id] = days;
  if ((i + 1) % 20 === 0) console.log(`  normals ${i + 1}/${troutGauges.length}`);
  await new Promise((r) => setTimeout(r, 250));
}
await write('normals.json', normals);

await write('meta.json', {
  snapshotDate: new Date().toISOString().slice(0, 10),
  counts: { streams: streams.length, land: forest.length + dnrLands.length, access: ramps.length + ada.length + parking.length + sites.length, roads: roads.length, closedRoads: closedRoads.length, trails: trails.length, gauges: gauges.length, gaugesWithNormals: Object.keys(normals).length },
});
