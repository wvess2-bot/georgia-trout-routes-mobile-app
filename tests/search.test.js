import { describe, it, expect } from 'vitest';
import { createSearch } from '../src/search.js';

const line = (/** @type {number[][]} */ ...c) => ({ type: 'LineString', coordinates: c });
const stream = (/** @type {string} */ Name, /** @type {string} */ Basin, /** @type {any} */ geometry) => ({ type: 'Feature', properties: { Name, Basin, Spec_Reg: 'No', Regs: 'None', Delay_har: 'No', Hvy_stock: 'No' }, geometry });

// Shapes follow the app's snapshot files; names are real Georgia waters and sites.
const data = {
  streams: [
    // Rock Creek in the Toccoa drainage, in two touching segments.
    stream('Rock Creek', 'Tennessee', line([-84.16, 34.70], [-84.15, 34.71])),
    stream('Rock Creek', 'Tennessee', line([-84.15, 34.71], [-84.14, 34.72])),
    // A different Rock Creek far to the west.
    stream('Rock Creek', 'Coosa', line([-85.30, 34.80], [-85.29, 34.81])),
    stream('Rock Creek Trib', 'Tennessee', line([-84.15, 34.715], [-84.155, 34.72])),
    stream('Toccoa River', 'Tennessee', line([-84.20, 34.75], [-84.18, 34.76])),
    stream('Little Rock Creek', 'Tennessee', line([-84.10, 34.69], [-84.09, 34.70])),
    stream(' ', ' ', line([-84.0, 34.5], [-84.01, 34.51])),
  ],
  access: [
    { type: 'Feature', properties: { kind: 'ramp', Name: 'Toccoa River - Sandy Bottoms', Waterbody: 'Toccoa River', County: 'Fannin' }, geometry: { type: 'Point', coordinates: [-84.27, 34.79] } },
    { type: 'Feature', properties: { kind: 'accessible', Location: 'Rock Creek', Type: 'fishing pier' }, geometry: { type: 'Point', coordinates: [-84.15, 34.705] } },
    { type: 'Feature', properties: { kind: 'wma-parking', PropName: 'COHUTTA WMA', Name: null }, geometry: { type: 'Point', coordinates: [-84.60, 34.90] } },
    { type: 'Feature', properties: { kind: 'wma-parking', PropName: 'COHUTTA WMA', Name: null }, geometry: { type: 'Point', coordinates: [-84.62, 34.92] } },
  ],
  land: [
    { type: 'Feature', properties: { NAME: 'COHUTTA WMA', MANAGING_A: 'Georgia Department of Natural Resources', Type: 'Wildlife Management Area' }, geometry: { type: 'Polygon', coordinates: [[[-84.7, 34.85], [-84.5, 34.85], [-84.5, 35.0], [-84.7, 35.0], [-84.7, 34.85]]] } },
    { type: 'Feature', properties: { NAME: 'COHUTTA WMA', MANAGING_A: 'Georgia Department of Natural Resources', Type: 'Wildlife Management Area' }, geometry: { type: 'Polygon', coordinates: [[[-84.5, 34.85], [-84.45, 34.85], [-84.45, 34.9], [-84.5, 34.9], [-84.5, 34.85]]] } },
  ],
  gauges: [
    { id: 'USGS-03558000', name: 'TOCCOA RIVER NEAR DIAL, GA', lat: 34.79, lon: -84.24 },
    { id: 'USGS-02330450', name: 'CHATTAHOOCHEE RIVER AT HELEN, GA', lat: 34.70, lon: -83.73 },
  ],
  pins: /** @type {import('../src/pins.js').Pin[]} */ ([
    { id: 'p1', lat: 34.71, lon: -84.15, type: 'parking', note: 'Gravel pull-off by the rock ledge', date: '2026-12-24T15:00:00.000Z' },
  ]),
};

describe('search', () => {
  const search = createSearch(data);
  /** @param {string} q @param {{lat: number, lon: number}} [near] */
  const labels = (q, near) => search(q, near).map((r) => `${r.kind}: ${r.title}`);

  it('returns nothing for an empty or one-letter search', () => {
    expect(search('')).toEqual([]);
    expect(search(' r ')).toEqual([]);
  });

  it('finds a river by name, whatever the capitals', () => {
    expect(labels('toccoa')).toEqual([
      'stream: Toccoa River',
      'access: Toccoa River - Sandy Bottoms',
      'gauge: TOCCOA RIVER NEAR DIAL, GA',
    ]);
  });

  it('shows one result per separate stream that shares a name, and joins touching segments', () => {
    const rocks = search('rock creek').filter((r) => r.kind === 'stream' && r.title === 'Rock Creek');
    expect(rocks).toHaveLength(2);
    expect(rocks.map((r) => r.subtitle).sort()).toEqual(['Trout stream · Coosa basin', 'Trout stream · Tennessee basin']);
    const toccoaRock = rocks.find((r) => r.subtitle.includes('Tennessee'));
    expect(toccoaRock?.bounds).toEqual({ south: 34.70, west: -84.16, north: 34.72, east: -84.14 });
  });

  it('puts names that start with the search ahead of names that only contain it', () => {
    const streams = labels('rock').filter((l) => l.startsWith('stream'));
    expect(streams.slice(0, 2)).toEqual(['stream: Rock Creek', 'stream: Rock Creek']);
    expect(streams.indexOf('stream: Little Rock Creek')).toBeGreaterThan(streams.lastIndexOf('stream: Rock Creek'));
  });

  it('lists a stream ahead of its unnamed tributaries, even when a tributary is nearer', () => {
    const nearTrib = { lat: 34.7175, lon: -84.1525 };
    const streams = search('rock', nearTrib).filter((r) => r.kind === 'stream').map((r) => r.title);
    expect(streams.indexOf('Rock Creek Trib')).toBeGreaterThan(streams.lastIndexOf('Rock Creek'));
    expect(streams.indexOf('Rock Creek Trib')).toBeGreaterThan(streams.indexOf('Little Rock Creek'));
  });

  it('puts the nearer of two same-named streams first when it knows where you are', () => {
    const west = search('rock creek', { lat: 34.8, lon: -85.3 }).filter((r) => r.title === 'Rock Creek' && r.kind === 'stream');
    expect(west[0].subtitle).toContain('Coosa');
    const east = search('rock creek', { lat: 34.7, lon: -84.15 }).filter((r) => r.title === 'Rock Creek' && r.kind === 'stream');
    expect(east[0].subtitle).toContain('Tennessee');
  });

  it('finds access points by their own name or by the water they are on', () => {
    expect(labels('sandy bottoms')).toEqual(['access: Toccoa River - Sandy Bottoms']);
    expect(labels('rock creek')).toContain('access: Rock Creek');
  });

  it('finds public land once, however many pieces it is mapped in, and its parking areas', () => {
    expect(labels('cohutta')).toEqual(['land: Cohutta WMA', 'access: Parking · Cohutta WMA', 'access: Parking · Cohutta WMA']);
  });

  it('finds gauges and my own pins', () => {
    expect(labels('helen')).toEqual(['gauge: CHATTAHOOCHEE RIVER AT HELEN, GA']);
    expect(labels('ledge')).toEqual(['pin: Gravel pull-off by the rock ledge']);
  });

  it('matches every word typed, in any order', () => {
    expect(labels('creek rock tennessee')).toEqual([]);
    expect(labels('dial toccoa')).toEqual(['gauge: TOCCOA RIVER NEAR DIAL, GA']);
  });

  it('never lists unnamed streams', () => {
    expect(search('unnamed')).toEqual([]);
    expect(search('trout stream')).toEqual([]);
  });

  it('caps each kind of result, so a common word does not bury the other kinds', () => {
    const many = Array.from({ length: 30 }, (_, i) => stream(`Mill Creek ${i}`, 'Coosa', line([-85 + i, 34], [-85 + i, 34.01])));
    const busy = createSearch({ streams: many, gauges: [{ id: 'g', name: 'MILL CREEK NEAR ELLIJAY, GA', lat: 34.6, lon: -84.5 }] });
    const results = busy('mill creek', undefined, 5);
    expect(results.filter((r) => r.kind === 'stream')).toHaveLength(5);
    expect(results.filter((r) => r.kind === 'gauge')).toHaveLength(1);
  });

  it('finds a pin added after the search was built', () => {
    /** @type {import('../src/pins.js').Pin[]} */
    const pins = [];
    const live = createSearch({ pins: () => pins });
    expect(live('beaver')).toEqual([]);
    pins.push({ id: 'p2', lat: 34.8, lon: -84.2, type: 'hazard', note: 'Beaver dam', date: '2026-12-30T15:00:00.000Z' });
    expect(live('beaver').map((r) => r.title)).toEqual(['Beaver dam']);
  });

  it('gives each result a spot on the map to go to', () => {
    const [toccoa] = search('toccoa river');
    expect(toccoa.center.lat).toBeGreaterThanOrEqual(34.75);
    expect(toccoa.center.lat).toBeLessThanOrEqual(34.76);
    expect(search('helen')[0].center).toEqual({ lat: 34.70, lon: -83.73 });
  });
});
