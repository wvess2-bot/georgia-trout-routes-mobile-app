import { describe, it, expect } from 'vitest';
import { rankStreams } from '../src/today.js';

/** @type {import('../src/today.js').Candidate} */
const base = { name: 'Plain Creek', basin: 'Coosa', miles: 10, stocked: null, conditions: 'unknown', kind: 'standard', hasNotes: false, rainInches: null };
const winter = '2026-12-30';
const summer = '2026-07-10';

describe('where to fish today', () => {
  it('puts a freshly stocked stream with no weekend since at the top', () => {
    const ranked = rankStreams([
      { ...base, name: 'Old Creek', stocked: { daysAgo: 12, weekends: 2 } },
      { ...base, name: 'Fresh Creek', stocked: { daysAgo: 2, weekends: 0 } },
    ], { today: summer, maxMiles: 50 });
    expect(ranked.map((r) => r.name)).toEqual(['Fresh Creek', 'Old Creek']);
    expect(ranked[0].reasons).toContain('Stocked 2 days ago, no weekend since');
    expect(ranked[1].reasons).toContain('Stocked 12 days ago, 2 weekends since');
  });

  it('prefers good flow to high or low flow, and drops water too warm for trout', () => {
    const ranked = rankStreams([
      { ...base, name: 'High Creek', conditions: 'high', stocked: { daysAgo: 3, weekends: 0 } },
      { ...base, name: 'Good Creek', conditions: 'good', stocked: { daysAgo: 3, weekends: 0 } },
      { ...base, name: 'Warm Creek', conditions: 'warm', stocked: { daysAgo: 3, weekends: 0 } },
    ], { today: summer, maxMiles: 50 });
    expect(ranked.map((r) => r.name)).toEqual(['Good Creek', 'High Creek']);
    expect(ranked[0].reasons).toContain('Flow near normal');
    expect(ranked[1].reasons).toContain('Flow above normal');
  });

  it('counts delayed-harvest water only in its season, 1 November to 14 May', () => {
    const dh = { ...base, name: 'DH Creek', kind: /** @type {const} */ ('delayed-harvest') };
    expect(rankStreams([dh], { today: winter, maxMiles: 50 })[0].reasons).toContain('Delayed harvest in season');
    expect(rankStreams([dh], { today: '2026-05-14', maxMiles: 50 })).toHaveLength(1);
    expect(rankStreams([dh], { today: summer, maxMiles: 50 })).toEqual([]);
  });

  it('leaves out streams with nothing going for them, and streams beyond the drive', () => {
    const ranked = rankStreams([
      base,
      { ...base, name: 'Far Creek', miles: 80, conditions: 'good' },
      { ...base, name: 'Near Creek', miles: 5, conditions: 'good' },
    ], { today: summer, maxMiles: 50 });
    expect(ranked.map((r) => r.name)).toEqual(['Near Creek']);
  });

  it('breaks ties by the shorter drive', () => {
    const ranked = rankStreams([
      { ...base, name: 'B Creek', miles: 40, conditions: 'good' },
      { ...base, name: 'A Creek', miles: 8, conditions: 'good' },
    ], { today: summer, maxMiles: 50 });
    expect(ranked.map((r) => r.name)).toEqual(['A Creek', 'B Creek']);
  });

  it('marks down ungauged water after heavy rain and says why', () => {
    const ranked = rankStreams([
      { ...base, name: 'Wet Creek', stocked: { daysAgo: 3, weekends: 0 }, rainInches: 1.8 },
      { ...base, name: 'Dry Creek', stocked: { daysAgo: 3, weekends: 0 }, rainInches: 0.1 },
    ], { today: summer, maxMiles: 50 });
    expect(ranked.map((r) => r.name)).toEqual(['Dry Creek', 'Wet Creek']);
    expect(ranked[1].reasons).toContain('1.8 in of rain in the last 3 days: may be high and muddy');
  });

  it('keeps one entry per stream, the best of its pieces', () => {
    const ranked = rankStreams([
      { ...base, name: 'Split Creek', miles: 30, conditions: 'good' },
      { ...base, name: 'Split Creek', miles: 6, conditions: 'good', stocked: { daysAgo: 1, weekends: 0 } },
    ], { today: summer, maxMiles: 50 });
    expect(ranked).toHaveLength(1);
    expect(ranked[0].miles).toBe(6);
  });
});
