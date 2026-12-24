import { describe, it, expect } from 'vitest';
import { createLandIndex } from '../src/land.js';

// A 1x1 degree square with a 0.2 degree private inholding cut out of its middle,
// plus a separate two-part unit. Coordinates are GeoJSON order: [lon, lat].
const land = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { NAME: 'Chattahoochee', MANAGING_A: 'United States Forest Service', Link: 'https://www.fs.usda.gov/conf' },
      geometry: { type: 'Polygon', coordinates: [
        [[-84, 34], [-83, 34], [-83, 35], [-84, 35], [-84, 34]],
        [[-83.6, 34.4], [-83.4, 34.4], [-83.4, 34.6], [-83.6, 34.6], [-83.6, 34.4]],
      ] },
    },
    {
      type: 'Feature',
      properties: { NAME: 'COHUTTA WMA', MANAGING_A: 'Georgia Department of Natural Resources', Type: 'Wildlife Management Area', Link: 'http://georgiawildlife.com/cohutta-wma' },
      geometry: { type: 'MultiPolygon', coordinates: [
        [[[-85, 34], [-84.9, 34], [-84.9, 34.1], [-85, 34.1], [-85, 34]]],
        [[[-85, 34.5], [-84.9, 34.5], [-84.9, 34.6], [-85, 34.6], [-85, 34.5]]],
      ] },
    },
  ],
};

describe('public land lookup', () => {
  const index = createLandIndex(land);

  it('names the unit and manager a point falls inside', () => {
    expect(index.at({ lat: 34.2, lon: -83.8 })).toEqual({
      name: 'Chattahoochee National Forest', manager: 'United States Forest Service', type: 'National Forest', link: 'https://www.fs.usda.gov/conf',
    });
  });

  it('treats a private inholding inside the boundary as not public', () => {
    expect(index.at({ lat: 34.5, lon: -83.5 })).toBeNull();
  });

  it('finds a point in either part of a multi-part unit', () => {
    expect(index.at({ lat: 34.55, lon: -84.95 })).toEqual({
      name: 'Cohutta WMA', manager: 'Georgia Department of Natural Resources', type: 'Wildlife Management Area', link: 'http://georgiawildlife.com/cohutta-wma',
    });
    expect(index.at({ lat: 34.05, lon: -84.95 })?.name).toBe('Cohutta WMA');
  });

  it('returns nothing outside all public land', () => {
    expect(index.at({ lat: 33.0, lon: -83.5 })).toBeNull();
    expect(index.at({ lat: 34.3, lon: -84.95 })).toBeNull();
  });
});
