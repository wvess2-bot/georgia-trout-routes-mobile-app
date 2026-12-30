import { describe, it, expect } from 'vitest';
import { routeDetails, simplify } from '../src/routes.js';
import { createSearch } from '../src/search.js';

// Records below are copied from the US Forest Service road and trail layers for the
// Chattahoochee-Oconee National Forest (2026-12-30), with `kind` added as the snapshot does.
const road44 = { kind: 'road', id: '44', name: 'CHATTAHOOCHEE RIVER', oper_maint_level: '3 - SUITABLE FOR PASSENGER CARS', surface_type: 'AGG - CRUSHED AGGREGATE OR GRAVEL', gis_miles: 8.199 };
const road4D = { kind: 'road', id: '4D', name: 'SPENCER', oper_maint_level: '2 - HIGH CLEARANCE VEHICLES', surface_type: 'AGG - CRUSHED AGGREGATE OR GRAVEL', gis_miles: 3.176 };
// From the Forest Service's "roads closed to motorized uses" layer; the snapshot marks these closed.
const road16B = { kind: 'road', closed: true, id: '16B', name: 'IRON MOUNTAIN', oper_maint_level: '2 - HIGH CLEARANCE VEHICLES', surface_type: 'NAT - NATIVE MATERIAL', gis_miles: 0.874 };
const emery = { kind: 'trail', trail_no: '97', trail_name: 'EMERY CREEK', trail_type: 'TERRA', trail_surface: 'NAT - NATIVE MATERIAL', hiker_pedestrian_managed: '01/01-12/31', pack_saddle_managed: null, bicycle_managed: null, motorcycle_managed: null, atv_managed: null, fourwd_managed: null, gis_miles: 0.356 };
const jonesDam = { kind: 'trail', trail_no: '223E', trail_name: 'FDR-872 JONES CREEK DAM TRAIL', trail_type: 'TERRA', trail_surface: 'NAT - NATIVE MATERIAL', hiker_pedestrian_managed: '01/01-12/31', pack_saddle_managed: '01/01-12/31', bicycle_managed: '01/01-12/31', motorcycle_managed: null, atv_managed: null, fourwd_managed: null, gis_miles: 3.177 };
const moates = { kind: 'trail', trail_no: '186', trail_name: 'MOATES KNOB OHV TRAIL', trail_type: 'TERRA', trail_surface: 'NAT - NATIVE MATERIAL', hiker_pedestrian_managed: null, pack_saddle_managed: null, bicycle_managed: null, motorcycle_managed: '03/16-01/02', atv_managed: '03/16-01/02', fourwd_managed: null, gis_miles: 3.507 };
const tibbs = { kind: 'trail', trail_no: '78G', trail_name: 'TIBBS ATV TRAIL', trail_type: 'TERRA', trail_surface: 'NAT - NATIVE MATERIAL', hiker_pedestrian_managed: null, pack_saddle_managed: null, bicycle_managed: null, motorcycle_managed: null, atv_managed: null, fourwd_managed: null, gis_miles: 4.414 };
const canoe = { kind: 'trail', trail_no: '200', trail_name: 'TOCCOA CANOE TRAIL', trail_type: 'WATER', trail_surface: 'WATER', hiker_pedestrian_managed: null, pack_saddle_managed: null, bicycle_managed: null, motorcycle_managed: null, atv_managed: null, fourwd_managed: null, gis_miles: 13.37 };

describe('forest road details', () => {
  it('names a road by its number and name and says what can drive it', () => {
    expect(routeDetails(road44)).toEqual({
      kind: 'road', title: 'Forest Road 44', name: 'Chattahoochee River',
      closed: false, vehicle: 'passenger', vehicleText: 'Suitable for passenger cars', surface: 'Gravel', miles: 8.2, uses: [],
    });
  });

  it('flags a road kept only for high-clearance vehicles', () => {
    const d = routeDetails(road4D);
    expect(d.title).toBe('Forest Road 4D');
    expect(d.vehicle).toBe('high-clearance');
    expect(d.vehicleText).toBe('High-clearance vehicles only');
  });

  it('says a road closed to motor vehicles is closed, whatever it was built for', () => {
    const d = routeDetails(road16B);
    expect(d.title).toBe('Forest Road 16B');
    expect(d.closed).toBe(true);
    expect(d.vehicle).toBeNull();
    expect(d.vehicleText).toBe('Closed to motor vehicles');
    expect(d.surface).toBe('Dirt');
  });

  it('describes paved and dirt surfaces in plain words', () => {
    expect(routeDetails({ ...road44, surface_type: 'AC - ASPHALT' }).surface).toBe('Paved');
    expect(routeDetails({ ...road44, surface_type: 'BST - BITUMINOUS SURFACE TREATMENT' }).surface).toBe('Paved');
    expect(routeDetails({ ...road44, surface_type: 'NAT - NATIVE MATERIAL' }).surface).toBe('Dirt');
    expect(routeDetails({ ...road44, surface_type: 'IMP - IMPROVED NATIVE MATERIAL' }).surface).toBe('Dirt');
  });
});

describe('forest trail details', () => {
  it('names a hiking trail and lists who it is managed for', () => {
    expect(routeDetails(emery)).toEqual({
      kind: 'trail', title: 'Emery Creek', name: 'Trail 97',
      closed: false, vehicle: null, vehicleText: null, surface: 'Dirt', miles: 0.4,
      uses: [{ use: 'Hiking', season: 'all year' }],
    });
  });

  it('keeps codes and numbers in a trail name as written', () => {
    expect(routeDetails(jonesDam).title).toBe('FDR-872 Jones Creek Dam Trail');
    expect(routeDetails(moates).title).toBe('Moates Knob OHV Trail');
    expect(routeDetails(jonesDam).uses.map((u) => u.use)).toEqual(['Hiking', 'Horses', 'Bicycles']);
  });

  it('gives the open season of a motor trail', () => {
    expect(routeDetails(moates).uses).toEqual([
      { use: 'Motorcycles', season: 'Mar 16 to Jan 2' },
      { use: 'ATVs', season: 'Mar 16 to Jan 2' },
    ]);
  });

  it('lists no uses when the Forest Service records none', () => {
    expect(routeDetails(tibbs).uses).toEqual([]);
  });

  it('calls a canoe trail a water trail', () => {
    const d = routeDetails(canoe);
    expect(d.kind).toBe('water-trail');
    expect(d.surface).toBe('Water');
  });
});

describe('simplifying a line for the snapshot', () => {
  it('drops points that sit on a straight run and keeps the corners', () => {
    const line = [[-84, 34], [-83.9999, 34.000001], [-83.9998, 34], [-83.9998, 34.001], [-83.999, 34.001]];
    expect(simplify(line, 0.00005)).toEqual([[-84, 34], [-83.9998, 34], [-83.9998, 34.001], [-83.999, 34.001]]);
  });

  it('always keeps both ends', () => {
    expect(simplify([[-84, 34], [-84.00001, 34.00001]], 0.001)).toEqual([[-84, 34], [-84.00001, 34.00001]]);
  });
});

describe('searching Forest Service sites', () => {
  // Records from the Forest Service recreation-sites layer (2026-12-30), in the snapshot's shape.
  const site = (/** @type {any} */ properties, /** @type {number[]} */ coordinates) => ({ type: 'Feature', properties: { kind: 'forest-site', ...properties }, geometry: { type: 'Point', coordinates } });
  const search = createSearch({ access: [
    site({ name: 'Hickey Gap Campground', type: 'Campground', fee: 'N' }, [-84.67167, 34.89362]),
    site({ name: 'Pinhoti 100/Highpoint Trailhead', type: 'Trailhead', fee: 'N', restroom: 'Vault toilet(s)' }, [-85.36334, 34.38917]),
  ] });

  it('finds a campground or trailhead by name, as an access point', () => {
    expect(search('hickey gap')).toMatchObject([{ kind: 'access', title: 'Hickey Gap Campground', subtitle: 'Forest Service campground', center: { lat: 34.89362, lon: -84.67167 } }]);
    expect(search('pinhoti')[0].subtitle).toBe('Forest Service trailhead');
  });
});

describe('searching forest roads and trails', () => {
  const line = (/** @type {number[][]} */ ...coordinates) => ({ type: 'LineString', coordinates });
  const feature = (/** @type {any} */ properties, /** @type {any} */ geometry) => ({ type: 'Feature', properties, geometry });
  const search = createSearch({
    routes: [
      feature(road44, line([-83.80, 34.75], [-83.78, 34.77])),
      feature(road44, line([-83.78, 34.77], [-83.76, 34.80])),
      feature(road4D, line([-84.60, 34.90], [-84.58, 34.91])),
      feature(emery, line([-84.65, 34.80], [-84.64, 34.81])),
      feature(canoe, line([-84.20, 34.75], [-84.25, 34.80])),
    ],
    gauges: [{ id: 'USGS-02330450', name: 'CHATTAHOOCHEE RIVER AT HELEN, GA', lat: 34.7, lon: -83.73 }],
  });

  it('finds a road by its name, as one result for all its pieces, ahead of gauges', () => {
    const results = search('chattahoochee river');
    expect(results.map((r) => `${r.kind}: ${r.title}`)).toEqual(['road: Forest Road 44 · Chattahoochee River', 'gauge: CHATTAHOOCHEE RIVER AT HELEN, GA']);
    expect(results[0].subtitle).toBe('Forest road · Suitable for passenger cars');
    expect(results[0].bounds).toEqual({ south: 34.75, west: -83.80, north: 34.80, east: -83.76 });
  });

  it('finds a road by its number', () => {
    expect(search('road 4d').map((r) => r.title)).toEqual(['Forest Road 4D · Spencer']);
    expect(search('fs 44').map((r) => r.title)).toEqual(['Forest Road 44 · Chattahoochee River']);
  });

  it('puts the road whose number was typed ahead of a nearer road whose number only starts with it', () => {
    const spur = { ...road44, id: '44C', name: 'POPLAR STUMP' };
    const both = createSearch({ routes: [feature(road44, line([-83.80, 34.75], [-83.78, 34.77])), feature(spur, line([-83.70, 34.70], [-83.69, 34.71]))] });
    expect(both('fs 44', { lat: 34.70, lon: -83.70 }).map((r) => r.title)).toEqual(['Forest Road 44 · Chattahoochee River', 'Forest Road 44C · Poplar Stump']);
  });

  it('lists the closed part of a road separately from the part open to vehicles', () => {
    const closed44 = { ...road44, closed: true };
    const both = createSearch({ routes: [feature(road44, line([-83.80, 34.75], [-83.78, 34.77])), feature(closed44, line([-83.78, 34.77], [-83.77, 34.78])), feature(road16B, line([-84.1, 34.6], [-84.09, 34.61]))] });
    expect(both('fs 44').map((r) => r.subtitle)).toEqual(['Forest road · Suitable for passenger cars', 'Forest road · Closed to motor vehicles']);
    expect(both('iron mountain').map((r) => `${r.title} (${r.subtitle})`)).toEqual(['Forest Road 16B · Iron Mountain (Forest road · Closed to motor vehicles)']);
  });

  it('finds trails by name', () => {
    expect(search('emery').map((r) => `${r.kind}: ${r.title} (${r.subtitle})`)).toEqual(['trail: Emery Creek (Forest trail 97 · Hiking)']);
    expect(search('toccoa canoe')[0].subtitle).toBe('Water trail 200');
  });
});
