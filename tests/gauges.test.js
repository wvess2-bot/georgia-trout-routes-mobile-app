import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseLatest, parseNormals, parseTrend, flowStatus, nearestGauge } from '../src/gauges.js';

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
