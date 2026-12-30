import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseStocked, stockedNear, weekendsSince } from '../src/stocking.js';

// Four real features from Georgia DNR's Recently_Stocked_Streams layer, recorded 2026-12-30.
// Dates were read off the raw LastStock values: Smith Creek DH 2026-12-18, Amicalola Creek DH
// 2026-12-17, Wildcat Creek 2026-10-02, Cooper Creek 2026-09-25.
const layer = JSON.parse(readFileSync(new URL('./fixtures/dnr-stocked.json', import.meta.url), 'utf8'));
const on = (/** @type {string} */ day) => new Date(`${day}T15:00:00-05:00`);

describe('stocked streams', () => {
  it('lists stocked streams newest first with the day they were stocked', () => {
    const stocked = parseStocked(layer, on('2026-12-30'));
    expect(stocked.map((s) => [s.name, s.date])).toEqual([
      ['Smith Creek DH', '2026-12-18'],
      ['Amicalola Creek DH', '2026-12-17'],
      ['Wildcat Creek', '2026-10-02'],
      ['Cooper Creek', '2026-09-25'],
    ]);
  });

  it('says how many days ago each was stocked', () => {
    const stocked = parseStocked(layer, on('2026-12-30'));
    expect(stocked.map((s) => s.daysAgo)).toEqual([12, 13, 89, 96]);
  });

  it('sorts each into this week, last week or older, the way DNR\'s map does', () => {
    expect(parseStocked(layer, on('2026-12-20')).map((s) => s.recency)).toEqual(['week', 'week', 'older', 'older']);
    expect(parseStocked(layer, on('2026-12-25')).map((s) => s.recency)).toEqual(['week', 'fortnight', 'older', 'older']);
    expect(parseStocked(layer, on('2026-12-30')).map((s) => s.recency)).toEqual(['fortnight', 'fortnight', 'older', 'older']);
    expect(parseStocked(layer, on('2027-01-02')).map((s) => s.recency)).toEqual(['older', 'older', 'older', 'older']);
  });

  it('gives each a spot on the stream to jump to', () => {
    const smith = parseStocked(layer, on('2026-12-30'))[0];
    // Smith Creek below Unicoi Lake, near Helen.
    expect(smith.center.lat).toBeGreaterThan(34.70);
    expect(smith.center.lat).toBeLessThan(34.73);
    expect(smith.center.lon).toBeGreaterThan(-83.74);
    expect(smith.center.lon).toBeLessThan(-83.71);
  });

  it('skips features with no stocking date', () => {
    const broken = { features: [{ properties: { Name: 'Nowhere Creek', LastStock: null }, geometry: { type: 'LineString', coordinates: [[-84, 34], [-84.01, 34.01]] } }] };
    expect(parseStocked(broken, on('2026-12-30'))).toEqual([]);
  });
});

describe('stocking at a tapped spot', () => {
  const stocked = parseStocked(layer, on('2026-12-30'));

  it('finds the stocked stretch a tap lands on', () => {
    // The first point of the Smith Creek DH line in the feed.
    expect(stockedNear({ lat: 34.72451, lon: -83.72655 }, stocked)?.name).toBe('Smith Creek DH');
  });

  it('finds it from a few yards off the line', () => {
    expect(stockedNear({ lat: 34.72451 + 0.0003, lon: -83.72655 }, stocked)?.name).toBe('Smith Creek DH');
  });

  it('finds nothing on water that was not stocked', () => {
    expect(stockedNear({ lat: 34.9, lon: -84.5 }, stocked)).toBeNull();
    // About 700 m from the Smith Creek line.
    expect(stockedNear({ lat: 34.72451 + 0.006, lon: -83.72655 - 0.006 }, stocked)).toBeNull();
  });
});

describe('weekends since a stocking', () => {
  // 18 Dec 2026 is a Friday; 19-20 and 26-27 Dec are the weekends that follow.
  it('is none on the day of stocking and on weekdays before the first weekend', () => {
    expect(weekendsSince('2026-12-14', '2026-12-18')).toBe(0);
    expect(weekendsSince('2026-12-18', '2026-12-18')).toBe(0);
  });
  it('counts a weekend as soon as its Saturday arrives', () => {
    expect(weekendsSince('2026-12-18', '2026-12-19')).toBe(1);
    expect(weekendsSince('2026-12-18', '2026-12-20')).toBe(1);
    expect(weekendsSince('2026-12-18', '2026-12-25')).toBe(1);
    expect(weekendsSince('2026-12-18', '2026-12-30')).toBe(2);
  });
  it('does not count the Saturday of stocking itself, but does count the Sunday after it', () => {
    expect(weekendsSince('2026-12-19', '2026-12-19')).toBe(0);
    expect(weekendsSince('2026-12-19', '2026-12-20')).toBe(1);
    expect(weekendsSince('2026-12-20', '2026-12-21')).toBe(0);
  });
  it('is carried on each stocked stretch', () => {
    const smith = parseStocked(layer, new Date('2026-12-30T15:00:00-05:00')).find((s) => s.name === 'Smith Creek DH');
    expect(smith?.weekends).toBe(2);
  });
});
