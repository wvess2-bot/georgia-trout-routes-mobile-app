import { describe, it, expect } from 'vitest';
import { conditions, matches, listMatches, FILTERS } from '../src/filters.js';

// Normal range for the Chattahoochee at Helen on 30 Dec, from USGS: 25th 80.6, median 120, 75th 172 cfs.
const normals = /** @type {[number, number, number]} */ ([80.6, 120, 172]);

describe('fishing conditions on a stream', () => {
  it('is good when a gauge that speaks for the stream reads near normal and the water is cool', () => {
    expect(conditions({ relation: 'same-stream', flowCfs: 132, normals, waterTempF: 41.5 })).toBe('good');
    expect(conditions({ relation: 'same-basin', flowCfs: 132, normals, waterTempF: null })).toBe('good');
  });
  it('is high or low when flow is outside the normal range', () => {
    expect(conditions({ relation: 'same-stream', flowCfs: 354, normals, waterTempF: 45 })).toBe('high');
    expect(conditions({ relation: 'same-stream', flowCfs: 60, normals, waterTempF: 45 })).toBe('low');
  });
  it('is warm when the water is at or above 68 F, whatever the flow', () => {
    expect(conditions({ relation: 'same-stream', flowCfs: 132, normals, waterTempF: 68 })).toBe('warm');
    expect(conditions({ relation: 'same-stream', flowCfs: 132, normals, waterTempF: 67.9 })).toBe('good');
  });
  it('is unknown without a reading, a normal range, or a gauge in the same basin', () => {
    expect(conditions({ relation: 'same-stream', flowCfs: null, normals, waterTempF: null })).toBe('unknown');
    expect(conditions({ relation: 'same-stream', flowCfs: 132, normals: undefined, waterTempF: null })).toBe('unknown');
    expect(conditions({ relation: 'other-basin', flowCfs: 132, normals, waterTempF: 45 })).toBe('unknown');
    expect(conditions({ relation: 'unknown', flowCfs: 132, normals, waterTempF: 45 })).toBe('unknown');
    expect(conditions(null)).toBe('unknown');
  });
});

describe('filtering streams', () => {
  const smith = { weekends: 2, stocked: /** @type {const} */ ('fortnight'), conditions: /** @type {const} */ ('good'), hasNotes: true, quiet: false, kind: /** @type {const} */ ('delayed-harvest') };
  const allen = { weekends: null, stocked: null, conditions: /** @type {const} */ ('high'), hasNotes: false, quiet: false, kind: /** @type {const} */ ('standard') };

  it('matches everything when no filter is on', () => {
    expect(matches([], allen)).toBe(true);
  });
  it('matches recently stocked streams, within 7 or 14 days', () => {
    expect(matches(['stocked14'], smith)).toBe(true);
    expect(matches(['stocked7'], smith)).toBe(false);
    expect(matches(['stocked7'], { ...smith, stocked: 'week' })).toBe(true);
    expect(matches(['stocked14'], { ...smith, stocked: 'older' })).toBe(false);
    expect(matches(['stocked14'], allen)).toBe(false);
  });
  it('matches streams in good condition now', () => {
    expect(matches(['good'], smith)).toBe(true);
    expect(matches(['good'], allen)).toBe(false);
  });
  it('requires every chosen filter', () => {
    expect(matches(['stocked14', 'good', 'notes', 'dh'], smith)).toBe(true);
    expect(matches(['good', 'special'], { ...smith, kind: 'standard' })).toBe(false);
  });
  it('counts delayed-harvest water as special-regulation water', () => {
    expect(matches(['special'], smith)).toBe(true);
    expect(matches(['special'], allen)).toBe(false);
  });
  it('matches streams stocked in the last 14 days with no weekend since', () => {
    expect(matches(['fresh'], { ...smith, stocked: 'week', weekends: 0 })).toBe(true);
    expect(matches(['fresh'], { ...smith, stocked: 'week', weekends: 1 })).toBe(false);
    expect(matches(['fresh'], { ...smith, stocked: 'older', weekends: 0 })).toBe(false);
    expect(matches(['fresh'], allen)).toBe(false);
  });
  it('matches little-known creeks', () => {
    expect(matches(['quiet'], { ...allen, quiet: true })).toBe(true);
    expect(matches(['quiet'], smith)).toBe(false);
  });
  it('keeps only streams within the chosen distance', () => {
    expect(matches([], { ...smith, miles: 12 }, 25)).toBe(true);
    expect(matches([], { ...smith, miles: 40 }, 25)).toBe(false);
    expect(matches(['dh'], { ...smith, miles: 12 }, 25)).toBe(true);
    expect(matches(['dh'], { ...allen, miles: 12 }, 25)).toBe(false);
  });
  it('ignores distance when none is chosen', () => {
    expect(matches([], { ...smith, miles: 400 }, 0)).toBe(true);
    expect(matches([], smith)).toBe(true);
  });
  it('names every filter for the screen', () => {
    expect(FILTERS.map((f) => f.id)).toEqual(['stocked7', 'stocked14', 'fresh', 'good', 'quiet', 'notes', 'special', 'dh']);
  });
});

describe('listing the streams that match', () => {
  const helen = { lat: 34.7015, lon: -83.7285 };
  const pieces = [
    { name: 'Smith Creek', basin: 'Chattahoochee', mid: { lat: 34.74, lon: -83.72 } },
    { name: 'Toccoa River', basin: 'Tennessee', mid: { lat: 34.79, lon: -84.24 } },
    { name: 'Smith Creek', basin: 'Chattahoochee', mid: { lat: 34.71, lon: -83.73 } },
    { name: 'Smith Creek', basin: 'Savannah', mid: { lat: 34.9, lon: -83.3 } },
    { name: '', basin: 'Chattahoochee', mid: { lat: 34.7, lon: -83.73 } },
  ];
  it('gives one line per named stream, nearest piece first, numbered from 1', () => {
    const list = listMatches(pieces, helen);
    expect(list.map((m) => [m.number, m.piece.name, m.piece.basin])).toEqual([[1, 'Smith Creek', 'Chattahoochee'], [2, 'Smith Creek', 'Savannah'], [3, 'Toccoa River', 'Tennessee']]);
    expect(list[0].piece).toBe(pieces[2]);
    expect(list[0].miles).toBeLessThan(1);
    expect(Math.round(list[2].miles)).toBe(30);
  });
  it('numbers only as many as get a pin', () => {
    expect(listMatches(pieces, helen, 2).map((m) => m.number)).toEqual([1, 2, null]);
  });
});
