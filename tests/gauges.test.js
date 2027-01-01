import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseLatest, parseNormals, parseTrend, flowStatus, nearestGauge, basinOfHuc, streamGauge, trendPoints, gaugeSilent } from '../src/gauges.js';

/** @param {string} name */
const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

// Fixtures are real USGS Water Data API responses for the Chattahoochee River at Helen, GA,
// recorded 2026-12-24. Expected values were read off the raw responses.
describe('gauge readings', () => {
  it('reads flow, gauge height, water temperature and time from a latest-values response', () => {
    const readings = parseLatest(fixture('usgs-latest-helen.json'));
    expect(readings.get('USGS-02330450')).toEqual({
      id: 'USGS-02330450',
      lat: 34.7009722222222,
      lon: -83.72925,
      flowCfs: 337,
      heightFt: 1.65,
      waterTempF: 50.9, // 10.5 °C
      time: '2026-12-24T19:00:00+00:00',
    });
  });

  it('leaves out measurements a gauge does not record', () => {
    const readings = parseLatest({ features: [
      { geometry: { type: 'Point', coordinates: [-84, 34.5] }, properties: { monitoring_location_id: 'USGS-1', parameter_code: '00060', value: '12.5', time: '2026-12-24T18:00:00+00:00' } },
    ] });
    expect(readings.get('USGS-1')).toMatchObject({ flowCfs: 12.5, heightFt: null, waterTempF: null });
  });

  it('ignores a flow value USGS reports as missing', () => {
    const readings = parseLatest({ features: [
      { geometry: { type: 'Point', coordinates: [-84, 34.5] }, properties: { monitoring_location_id: 'USGS-1', parameter_code: '00060', value: null, time: '2026-12-24T18:00:00+00:00' } },
    ] });
    expect(readings.get('USGS-1')?.flowCfs ?? null).toBeNull();
  });
});

describe('normal flow for the date', () => {
  it('reads the 25th, 50th and 75th percentiles for a day', () => {
    expect(parseNormals(fixture('usgs-normals-helen.json'))['12-24']).toEqual([86.7, 123, 249.5]);
  });

  it('calls flow below, near or above normal against the 25th and 75th percentiles', () => {
    const normals = /** @type {[number, number, number]} */ ([86.7, 123, 249.5]);
    expect(flowStatus(337, normals)).toBe('above');
    expect(flowStatus(60, normals)).toBe('below');
    expect(flowStatus(123, normals)).toBe('near');
    expect(flowStatus(86.7, normals)).toBe('near');
    expect(flowStatus(249.5, normals)).toBe('near');
  });

  it('is unknown without normals or without a flow', () => {
    expect(flowStatus(337, undefined)).toBe('unknown');
    expect(flowStatus(null, [86.7, 123, 249.5])).toBe('unknown');
  });
});

describe('flow trend', () => {
  it('returns daily mean flow oldest first', () => {
    const trend = parseTrend(fixture('usgs-daily-helen.json'));
    expect(trend[0]).toEqual({ date: '2026-12-14', flowCfs: 375 });
    expect(trend[trend.length - 1]).toEqual({ date: '2026-12-23', flowCfs: 308 });
    expect(trend).toHaveLength(10);
  });
});

describe('nearest gauge', () => {
  const gauges = [
    { id: 'A', lat: 34.8, lon: -84 },
    { id: 'B', lat: 35.5, lon: -84 },
  ];
  it('picks the closest gauge and reports the distance', () => {
    // 0.1 degrees of latitude is 11.1 km.
    const near = nearestGauge({ lat: 34.7, lon: -84 }, gauges);
    expect(near?.gauge.id).toBe('A');
    expect(near?.km).toBeCloseTo(11.1, 1);
  });
  it('returns nothing when no gauge is within 25 km', () => {
    expect(nearestGauge({ lat: 34.0, lon: -84 }, gauges)).toBeNull();
  });
});

// Real USGS gauges around Helen and Hiawassee, with the hydrologic unit USGS files each under (2026-12-30).
const helen = { id: 'USGS-02330450', name: 'CHATTAHOOCHEE RIVER AT HELEN, GA', lat: 34.70097, lon: -83.72925, huc: '03130001' };
const soque = { id: 'USGS-023312495', name: 'SOQUE RIVER AT GA 197, NEAR CLARKESVILLE, GA', lat: 34.61861, lon: -83.52889, huc: '03130001' };
const brier = { id: 'USGS-03544947', name: 'BRIER CREEK NEAR HIAWASSEE, GA', lat: 34.83482, lon: -83.70934, huc: '06020002' };
const tallulah = { id: 'USGS-02178400', name: 'TALLULAH RIVER NEAR CLAYTON, GA', lat: 34.88997, lon: -83.53064, huc: '03060102' };
const terrora = { id: 'USGS-02181350', name: 'TALLULAH R AT TERRORA PWRHSE, NR TALLULAH FALLS,GA', lat: 34.75028, lon: -83.405, huc: '03060102' };
const around = [helen, soque, brier, tallulah, terrora];

describe('river basin of a gauge', () => {
  it('names the basin DNR uses for trout streams from a USGS hydrologic unit', () => {
    expect(basinOfHuc('03130001')).toBe('Chattahoochee');
    expect(basinOfHuc('06020002')).toBe('Tennessee');
    expect(basinOfHuc('03060102')).toBe('Savannah');
    expect(basinOfHuc('03150102')).toBe('Coosa');
    expect(basinOfHuc('03150108')).toBe('Tallapoosa');
  });
  it('tells the Flint from the Chattahoochee, which share a larger unit', () => {
    expect(basinOfHuc('03130005')).toBe('Flint');
  });
  it('gives nothing for a missing or unrecognised unit', () => {
    expect(basinOfHuc(undefined)).toBeNull();
    expect(basinOfHuc('03110201')).toBeNull();
  });
});

describe('the gauge for a stream', () => {
  it('prefers a gauge named for the stream itself', () => {
    const g = streamGauge({ lat: 34.74, lon: -83.75 }, { name: 'Chattahoochee River', basin: 'Chattahoochee' }, around);
    expect(g?.gauge.id).toBe('USGS-02330450');
    expect(g?.relation).toBe('same-stream');
  });
  it('recognises the stream in a gauge name that abbreviates River', () => {
    const g = streamGauge({ lat: 34.76, lon: -83.42 }, { name: 'Tallulah River', basin: 'Savannah' }, [terrora]);
    expect(g?.relation).toBe('same-stream');
  });
  it('picks a same-basin gauge over a nearer one across the divide', () => {
    // Upper Chattahoochee headwaters: Brier Creek's gauge is closer but drains to the Tennessee.
    const spot = { lat: 34.80, lon: -83.74 };
    expect(nearestGauge(spot, around)?.gauge.id).toBe('USGS-03544947');
    const g = streamGauge(spot, { name: 'Low Gap Creek', basin: 'Chattahoochee' }, around);
    expect(g?.gauge.id).toBe('USGS-02330450');
    expect(g?.relation).toBe('same-basin');
    expect(g?.km).toBeCloseTo(11.1, 0);
  });
  it('falls back to the nearest gauge and says it is in another basin', () => {
    const g = streamGauge({ lat: 34.80, lon: -83.74 }, { name: 'Some Creek', basin: 'Coosa' }, around);
    expect(g?.gauge.id).toBe('USGS-03544947');
    expect(g?.relation).toBe('other-basin');
  });
  it('does not claim a basin for a gauge whose unit is unknown', () => {
    const g = streamGauge({ lat: 34.70, lon: -83.73 }, { name: 'Smith Creek', basin: 'Chattahoochee' }, [{ ...helen, huc: undefined }]);
    expect(g?.relation).toBe('unknown');
  });
  it('returns nothing when no gauge is within range', () => {
    expect(streamGauge({ lat: 33.0, lon: -84 }, { name: 'X', basin: 'Coosa' }, around)).toBeNull();
  });
});

describe('days on the flow chart', () => {
  const week = ['22', '23', '24', '25', '26', '27', '28', '29'].map((d, i) => ({ date: `2026-12-${d}`, flowCfs: 100 + i }));
  it('gives the last seven days oldest first, then the latest reading', () => {
    const points = trendPoints(week, 250);
    expect(points).toHaveLength(8);
    expect(points[0]).toEqual({ date: '2026-12-23', flowCfs: 101 });
    expect(points[6]).toEqual({ date: '2026-12-29', flowCfs: 107 });
    expect(points[7]).toEqual({ date: null, flowCfs: 250 });
  });
  it('leaves out the latest reading when there is none', () => {
    expect(trendPoints(week.slice(0, 3), null).map((p) => p.date)).toEqual(['2026-12-22', '2026-12-23', '2026-12-24']);
  });
});

describe('gauges that have stopped reporting', () => {
  const checked = Date.parse('2027-01-01T20:00:00Z');
  const reading = (/** @type {string|null} */ time) => ({ id: 'USGS-1', lat: 34, lon: -84, flowCfs: 100, heightFt: 1, waterTempF: null, time });
  it('is silent when the newest reading is more than 14 days older than the check', () => {
    expect(gaugeSilent(reading('2026-12-18T19:59:00Z'), checked)).toBe(true);
    expect(gaugeSilent(reading('2026-12-18T20:01:00Z'), checked)).toBe(false);
    expect(gaugeSilent(reading('2027-01-01T19:30:00Z'), checked)).toBe(false);
  });
  it('is silent when USGS returned nothing for it, or a reading with no time', () => {
    expect(gaugeSilent(undefined, checked)).toBe(true);
    expect(gaugeSilent(reading(null), checked)).toBe(true);
  });
  it('is never silent before readings have been fetched', () => {
    expect(gaugeSilent(undefined, null)).toBe(false);
  });
});
