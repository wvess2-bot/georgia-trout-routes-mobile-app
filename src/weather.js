// Weather: recent rain from USGS rain gauges and the National Weather Service forecast.
import { distanceKm } from './gauges.js';

/** @typedef {{date: string, inches: number}} RainDay */
/** @typedef {{id: string, lat: number, lon: number, days: RainDay[]}} RainGauge */
/** @typedef {{name: string, daytime: boolean, tempF: number|null, rainChance: number|null, summary: string}} ForecastPeriod */

/**
 * @param {any} collection  USGS daily values of rainfall (parameter 00045, daily sum)
 * @returns {RainGauge[]}  each gauge with its days oldest first
 */
export function parseRain(collection) {
  /** @type {Map<string, RainGauge>} */
  const byId = new Map();
  for (const f of collection?.features ?? []) {
    const id = f?.properties?.monitoring_location_id;
    const date = f?.properties?.time;
    const inches = Number.parseFloat(f?.properties?.value);
    const at = f?.geometry?.coordinates;
    if (typeof id !== 'string' || typeof date !== 'string' || !Number.isFinite(inches) || !Array.isArray(at)) continue;
    /** @type {RainGauge} */
    const gauge = byId.get(id) ?? { id, lat: at[1], lon: at[0], days: [] };
    gauge.days.push({ date: date.slice(0, 10), inches });
    byId.set(id, gauge);
  }
  for (const g of byId.values()) g.days.sort((a, b) => a.date.localeCompare(b.date));
  return [...byId.values()];
}

/**
 * Rain at the nearest rain gauge over its last few full days.
 * @param {{lat: number, lon: number}} point
 * @param {RainGauge[]} gauges
 * @param {number} [maxKm]
 * @param {number} [days]
 * @returns {{id: string, km: number, inches: number, from: string, to: string, days: RainDay[]}|null}
 */
export function rainNear(point, gauges, maxKm = 30, days = 3) {
  /** @type {RainGauge|null} */
  let best = null;
  let bestKm = maxKm;
  for (const g of gauges) {
    const km = distanceKm(point, g);
    if (km <= bestKm && g.days.length) { best = g; bestKm = km; }
  }
  if (!best) return null;
  const last = best.days.slice(-days);
  return { id: best.id, km: bestKm, inches: Math.round(last.reduce((sum, d) => sum + d.inches, 0) * 100) / 100, from: last[0].date, to: last[last.length - 1].date, days: last };
}

/**
 * The forecast address the weather service gives for a spot.
 * @param {any} point  reply from api.weather.gov/points/{lat},{lon}
 * @returns {string|null}
 */
export function forecastUrl(point) {
  const url = point?.properties?.forecast;
  return typeof url === 'string' && url.startsWith('https://api.weather.gov/gridpoints/') ? url : null;
}

/**
 * @param {any} forecast  reply from the forecast address
 * @param {number} [count]
 * @returns {ForecastPeriod[]}
 */
export function parseForecast(forecast, count = 4) {
  const periods = forecast?.properties?.periods;
  if (!Array.isArray(periods)) return [];
  return periods.slice(0, count).map((p) => ({
    name: String(p.name ?? ''),
    daytime: p.isDaytime === true,
    tempF: typeof p.temperature === 'number' ? p.temperature : null,
    rainChance: typeof p.probabilityOfPrecipitation?.value === 'number' ? p.probabilityOfPrecipitation.value : null,
    summary: String(p.shortForecast ?? ''),
  }));
}
