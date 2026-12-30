import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseRain, rainNear, forecastUrl, parseForecast } from '../src/weather.js';

const load = (/** @type {string} */ name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
// Real USGS daily rain totals for gauges around Helen, recorded 2026-12-30 (days 26-29 Dec).
const rainFeed = load('usgs-rain-daily.json');
// Real National Weather Service replies for Helen, recorded 2026-12-30.
const point = load('nws-point-helen.json');
const forecast = load('nws-forecast-helen.json');

describe('recent rain', () => {
  it('groups daily totals by rain gauge, oldest day first', () => {
    const gauges = parseRain(rainFeed);
    const g = gauges.find((x) => x.id === 'USGS-02331600');
    expect(g?.days).toEqual([
      { date: '2026-12-26', inches: 0 }, { date: '2026-12-27', inches: 0.41 }, { date: '2026-12-28', inches: 0 }, { date: '2026-12-29', inches: 0 },
    ]);
    expect(g?.lat).toBeCloseTo(34.5407, 3);
  });

  it('gives the rain at the nearest gauge over the last three full days', () => {
    const near = rainNear({ lat: 34.55, lon: -83.62 }, parseRain(rainFeed));
    expect(near?.id).toBe('USGS-02331600');
    expect(near?.inches).toBeCloseTo(0.41, 2);
    expect(near?.from).toBe('2026-12-27');
    expect(near?.to).toBe('2026-12-29');
    expect(near?.km).toBeLessThan(2);
  });

  it('gives nothing when no rain gauge is close', () => {
    expect(rainNear({ lat: 31.0, lon: -82.0 }, parseRain(rainFeed))).toBeNull();
  });

  it('copes with an empty or broken feed', () => {
    expect(parseRain(null)).toEqual([]);
    expect(parseRain({ features: [{ properties: { monitoring_location_id: 'X', time: '2026-12-29', value: 'n/a' }, geometry: null }] })).toEqual([]);
  });
});

describe('forecast', () => {
  it('finds the forecast address for a spot', () => {
    expect(forecastUrl(point)).toBe('https://api.weather.gov/gridpoints/FFC/71,131/forecast');
  });
  it('refuses an address that is not the weather service', () => {
    expect(forecastUrl({ properties: { forecast: 'https://example.com/x' } })).toBeNull();
    expect(forecastUrl({})).toBeNull();
  });
  it('lists the next periods with temperature, chance of rain and a short description', () => {
    const periods = parseForecast(forecast, 4);
    expect(periods).toHaveLength(4);
    expect(periods[0]).toEqual({ name: 'Tonight', daytime: false, tempF: 26, rainChance: 0, summary: 'Partly Cloudy' });
    expect(periods[1]).toMatchObject({ name: 'Thursday', daytime: true, tempF: 50 });
  });
  it('copes with a broken forecast', () => {
    expect(parseForecast({}, 4)).toEqual([]);
  });
});
